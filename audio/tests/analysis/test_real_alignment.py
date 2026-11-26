"""Real-model alignment on LibriSpeech dev-clean speech against Montreal Forced Aligner word
timings, and the int8 model's refined word onsets against the fp32 reference model's (spec
§6 Models: int8 ships only while their median difference stays within 10 ms)."""

from pathlib import Path

import numpy as np
import pytest
from fastapi.testclient import TestClient

from app.analysis.align.emissions import Wav2Vec2PhonemeModel
from app.analysis.runtime import ALIGNER_NAME, AnalysisModels, load_analysis_models
from app.core.memory import resident_mib
from app.core.models import onnx_session, read_manifest, verify_model
from app.core.settings import Settings
from app.core.threads import available_cpus
from app.main import create_app
from tests.analysis.librispeech import (
    Utterance,
    align_bars,
    concatenated,
    load_utterances,
    word_index,
)
from tests.analysis.take_helpers import ANALYSIS_ID
from tests.helpers import ingest_outputs, new_key, post, store

MODEL_DIR = Path(__file__).parents[2] / "models"
ARENA_LEFT_MIB = 150.0
REFERENCE_NAME = "aligner_reference"
ONSET_TOLERANCE_MS = 60.0
WITHIN_TOLERANCE_SHARE = 0.9
ACCEPTED_SHARE = 0.8
INT8_MEDIAN_LIMIT_MS = 10.0
LONG_TAKE_GAP_S = 0.7
MS = 1000.0

pytestmark = pytest.mark.models


def _reference_models(int8: AnalysisModels) -> AnalysisModels:
    manifest = read_manifest(MODEL_DIR)
    assert manifest is not None
    entry = next(e for e in manifest.models if e.name == REFERENCE_NAME)
    files = verify_model(MODEL_DIR, entry).paths
    aligner = Wav2Vec2PhonemeModel.from_files(
        onnx_session(files["model"], available_cpus()), files["vocab"]
    )
    return AnalysisModels(
        aligner=aligner, vad=int8.vad, entries={**int8.entries, ALIGNER_NAME: entry}
    )


@pytest.fixture(scope="module")
def models() -> tuple[AnalysisModels, AnalysisModels]:
    settings = Settings(
        audio_service_token="t" * 40,
        storage_dir=Path("/unused"),
        model_dir=MODEL_DIR,
    )
    int8 = load_analysis_models(settings)
    assert int8.ready
    return int8, _reference_models(int8)


def _client(settings: Settings, models: AnalysisModels) -> TestClient:
    return TestClient(create_app(settings, load_models=lambda _: models))


def _signal(
    client: TestClient, headers: dict[str, str], storage_dir: Path, utterance: Utterance
) -> tuple[str, dict]:
    ingest = post(
        client,
        "/v1/ingest/audio",
        {
            "subject": "take",
            "input_key": store(storage_dir, utterance.audio),
            "outputs": ingest_outputs("take"),
        },
        headers,
    )
    key = ingest["processing"]["key"]
    body = {
        "analysis_id": ANALYSIS_ID,
        "input_key": key,
        "outputs": {"data": new_key("analysis", "json")},
        "original_lossless": True,
    }
    return key, post(client, "/v1/analyze/take/signal", body, headers)


def _align(client: TestClient, headers: dict[str, str], key: str, u: Utterance) -> dict:
    body = {"analysis_id": ANALYSIS_ID, "input_key": key, "bars": align_bars(u)}
    return post(client, "/v1/analyze/take/align", body, headers)


def _refined_points(
    client: TestClient, headers: dict[str, str], signal: dict, alignment: dict
) -> dict[int, float]:
    body = {
        "analysis_id": ANALYSIS_ID,
        "duration_ms": signal["duration_ms"],
        "signal_data_key": signal["data_file"]["key"],
        "offset_ms": 0.0,
        "role": "main",
        "take_source": "recorded",
        "grid": None,
        "nuclei": signal["nuclei"],
        "activity": signal["activity"],
        "breaths": signal["breaths"],
        "alignment": {
            key: alignment[key]
            for key in ("method", "mean_confidence", "performed_bars", "unplaced")
        },
    }
    words = post(client, "/v1/analyze/take/delivery", body, headers)["words"]
    return {
        word_index(w["bar_ref"], w["index"]): w["timing_point_ms"]
        for w in words
        if w["occurrence"] > 0
    }


def _aligned_starts(alignment: dict) -> dict[int, float]:
    return {
        word_index(bar["bar_ref"], word["index"]): word["start_ms"]
        for bar in alignment["performed_bars"]
        for word in bar["words"]
        if word["start_ms"] is not None and word["status"] != "wildcard"
    }


def test_librispeech_words_align_within_60_ms_and_int8_matches_fp32(
    settings: Settings,
    headers: dict[str, str],
    storage_dir: Path,
    models: tuple[AnalysisModels, AnalysisModels],
) -> None:
    int8, fp32 = models
    methods: dict[str, str] = {}
    errors_ms: list[float] = []
    total_words = 0
    int8_vs_fp32_ms: list[float] = []
    with _client(settings, int8) as client, _client(settings, fp32) as reference:
        for utterance in load_utterances():
            key, signal = _signal(client, headers, storage_dir, utterance)
            aligned = _align(client, headers, key, utterance)
            methods[utterance.id] = aligned["method"]
            starts = _aligned_starts(aligned)
            total_words += utterance.pronounced_words
            errors_ms += [
                abs(start - utterance.starts_s[index] * MS) for index, start in starts.items()
            ]
            reference_aligned = _align(reference, headers, key, utterance)
            if aligned["method"] != "ctc" or reference_aligned["method"] != "ctc":
                continue
            int8_points = _refined_points(client, headers, signal, aligned)
            fp32_points = _refined_points(reference, headers, signal, reference_aligned)
            int8_vs_fp32_ms += [
                abs(point - fp32_points[index])
                for index, point in int8_points.items()
                if index in fp32_points
            ]
    within = sum(error <= ONSET_TOLERANCE_MS for error in errors_ms)
    accepted = [u for u, method in methods.items() if method == "ctc"]
    print(
        f"\nlibrispeech: {len(accepted)}/{len(methods)} utterances accepted ({methods}); "
        f"{len(errors_ms)}/{total_words} words placed, "
        f"{within} within {ONSET_TOLERANCE_MS:g} ms, median {np.median(errors_ms):.1f} ms; "
        f"int8 vs fp32 refined onsets median {np.median(int8_vs_fp32_ms):.1f} ms "
        f"over {len(int8_vs_fp32_ms)} words"
    )
    assert len(accepted) >= ACCEPTED_SHARE * len(methods)
    assert within >= WITHIN_TOLERANCE_SHARE * total_words
    assert float(np.median(int8_vs_fp32_ms)) <= INT8_MEDIAN_LIMIT_MS


def test_long_take_aligns_across_window_boundaries(
    settings: Settings,
    headers: dict[str, str],
    storage_dir: Path,
    tmp_path: Path,
    models: tuple[AnalysisModels, AnalysisModels],
) -> None:
    take = concatenated(load_utterances(), LONG_TAKE_GAP_S, tmp_path / "long.flac")
    with _client(settings, models[0]) as client:
        key, _ = _signal(client, headers, storage_dir, take)
        aligned = _align(client, headers, key, take)
    starts = _aligned_starts(aligned)
    errors_ms = [abs(start - take.starts_s[index] * MS) for index, start in starts.items()]
    within = sum(error <= ONSET_TOLERANCE_MS for error in errors_ms)
    print(
        f"\nlong take {take.starts_s[-1]:.0f} s: {aligned['method']}, "
        f"{len(errors_ms)}/{take.pronounced_words} words placed, {within} within "
        f"{ONSET_TOLERANCE_MS:g} ms, median {np.median(errors_ms):.1f} ms"
    )
    assert aligned["method"] == "ctc"
    assert within >= WITHIN_TOLERANCE_SHARE * take.pronounced_words


def test_aligner_hands_its_arena_back_after_a_pass() -> None:
    manifest = read_manifest(MODEL_DIR)
    assert manifest is not None
    entry = next(e for e in manifest.models if e.name == ALIGNER_NAME)
    files = verify_model(MODEL_DIR, entry).paths
    aligner = Wav2Vec2PhonemeModel.from_files(
        onnx_session(files["model"], available_cpus()), files["vocab"]
    )
    aligner.log_posteriors(np.zeros(16_000, dtype=np.float32))
    take = np.random.default_rng(12).standard_normal(16_000 * 45).astype(np.float32) * 0.1
    before = resident_mib()
    aligner.log_posteriors(take)
    assert resident_mib() - before < ARENA_LEFT_MIB
