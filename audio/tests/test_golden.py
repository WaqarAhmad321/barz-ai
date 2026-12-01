"""Writes one real response per endpoint to tests/golden/*.json. The server's Zod mirrors
(server/src/modules/analysis/audio-contracts.ts) parse every file, so the contracts cannot
drift silently. Inputs and keys are fixed, so the files change only when a response does."""

from pathlib import Path

import numpy as np
from fastapi.testclient import TestClient
from pydantic import BaseModel

from app.analysis.align.schemas import TakeAlignResponse
from app.analysis.beat.schemas import BeatAnalysisResponse
from app.analysis.delivery.schemas import TakeDeliveryResponse
from app.analysis.ingest.schemas import IngestResponse
from app.analysis.runtime import AnalysisModels
from app.analysis.take.schemas import TakeSignalResponse
from app.core.health import MetaResponse, ReadyResponse
from app.core.settings import Settings
from app.main import create_app
from tests.analysis.take_helpers import ANALYSIS_ID, store_audio
from tests.fakes.emissions import PlantedPhonemeModel, perform
from tests.fixtures import synth
from tests.helpers import ingest_outputs, new_key, store, write_golden

LYRICS = [["M", "AE", "N"], ["T", "UU"], ["P", "AA", "R"], ["D", "I", "L"]]


def _ok(
    client: TestClient, path: str, body: object, headers: dict[str, str], model: type[BaseModel]
) -> dict:
    response = client.post(path, json=body, headers=headers)
    assert response.status_code == 200, response.text
    payload = response.json()
    model.model_validate(payload)
    return payload


def test_write_golden_responses(
    settings: Settings, headers: dict[str, str], storage_dir: Path, tmp_path: Path
) -> None:
    onsets = [1.0 + 0.25 * i for i in range(12)]
    timeline, _ = perform(LYRICS, 1.0)
    models = AnalysisModels(aligner=PlantedPhonemeModel(timeline))
    with TestClient(create_app(settings, load_models=lambda _: models)) as client:
        write_golden("health", client.get("/v1/health").json())
        ready = client.get("/v1/health/ready")
        ReadyResponse.model_validate(ready.json())
        write_golden("health_ready", ready.json())
        meta = client.get("/v1/meta", headers=headers).json()
        MetaResponse.model_validate(meta)
        meta["ffmpeg_version"] = "7.1"
        write_golden("meta", meta)
        with client.app.state.limiter.slot():  # type: ignore[attr-defined]
            write_golden(
                "problem_busy", client.post("/v1/ingest/audio", json={}, headers=headers).json()
            )

        take = synth.synthetic_take(onsets, seconds=6.0, breaths_s=(4.4,))
        source = synth.write_wav(tmp_path / "golden-take.wav", take)
        ingest = _ok(
            client,
            "/v1/ingest/audio",
            {
                "subject": "take",
                "input_key": store(storage_dir, source, "take", label="g-take"),
                "outputs": ingest_outputs("take", "g-take"),
            },
            headers,
            IngestResponse,
        )
        write_golden("ingest_audio", ingest)

        drums, _ = synth.drum_pattern(100, 6, kicks=(0, 2.5), snares=(1, 3), hats_per_beat=2)
        beat = _ok(
            client,
            "/v1/analyze/beat",
            {
                "analysis_id": ANALYSIS_ID,
                "input_key": store_audio(
                    storage_dir, tmp_path, np.stack([drums, drums], axis=1), "beat", "g-beat"
                ),
                "outputs": {"data": new_key("analysis", "json", "g-beat-data")},
            },
            headers,
            BeatAnalysisResponse,
        )
        write_golden("analyze_beat", beat)

        take_key = store_audio(storage_dir, tmp_path, take, "take", "g-signal")
        signal = _ok(
            client,
            "/v1/analyze/take/signal",
            {
                "analysis_id": ANALYSIS_ID,
                "input_key": take_key,
                "outputs": {"data": new_key("analysis", "json", "g-signal-data")},
                "original_lossless": True,
            },
            headers,
            TakeSignalResponse,
        )
        write_golden("analyze_take_signal", signal)

        bars = [
            {
                "ref": "bar-1",
                "section_ref": "verse",
                "words": [{"pronunciations": [w]} for w in LYRICS],
            }
        ]
        align = _ok(
            client,
            "/v1/analyze/take/align",
            {"analysis_id": ANALYSIS_ID, "input_key": take_key, "bars": bars},
            headers,
            TakeAlignResponse,
        )
        write_golden("analyze_take_align", align)

        delivery = _ok(
            client,
            "/v1/analyze/take/delivery",
            {
                "analysis_id": ANALYSIS_ID,
                "duration_ms": signal["duration_ms"],
                "signal_data_key": signal["data_file"]["key"],
                "offset_ms": 0.0,
                "role": "main",
                "take_source": "recorded",
                "grid": {
                    "beats_ms": beat["grid"]["beats_ms"],
                    "downbeats_ms": beat["grid"]["downbeats_ms"],
                    "bpm": beat["tempo"]["bpm"],
                    "source": "beat",
                },
                "nuclei": signal["nuclei"],
                "activity": signal["activity"],
                "breaths": signal["breaths"],
                "alignment": {
                    "method": align["method"],
                    "mean_confidence": align["mean_confidence"],
                    "performed_bars": align["performed_bars"],
                    "unplaced": align["unplaced"],
                },
                "written_syllables": {"bar-1": 5},
            },
            headers,
            TakeDeliveryResponse,
        )
        write_golden("analyze_take_delivery", delivery)
