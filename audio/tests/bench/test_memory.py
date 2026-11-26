"""Peak memory per call at 3 and 10 minutes (48 kHz: stereo beats and uploads, mono takes),
each call in a fresh worker process with the models loaded, as production workers run. Every
call's growth must stay within the prediction memory admission uses (app/analysis/memory.py);
the table shows which calls take the host-wide heavy-memory lock. Run on the deploy machine:
uv run pytest -m bench -s"""

from dataclasses import dataclass
from pathlib import Path

import numpy as np
import pytest

from app.analysis import memory
from app.analysis.ingest.pipeline import max_decode_seconds
from app.core.ffmpeg import AudioStream
from app.core.memory import CALL_BUDGET_MIB
from app.core.settings import Settings
from tests.analysis.take_helpers import ANALYSIS_ID, store_audio
from tests.fixtures import synth
from tests.helpers import ingest_outputs, new_key, store
from tests.memory import CallMemory, measure_call

MODEL_DIR = Path(__file__).parents[2] / "models"
LENGTHS_S = (180.0, 600.0)
WORDS = [["M", "AE", "N"], ["T", "UU"], ["P", "AA", "R"], ["D", "I", "L"], ["S", "E"]]
UPLOAD = AudioStream("pcm_s16le", 48_000, 2, 16, is_float_pcm=False, is_lossless=True)


@dataclass(frozen=True)
class Measured:
    name: str
    seconds: float
    call: CallMemory
    predicted_growth_mib: float

    @property
    def predicted_peak_mib(self) -> float:
        return self.call.startup_mib + self.predicted_growth_mib


def _call(settings: Settings, path: str, body: dict, headers: dict[str, str]) -> CallMemory:
    return measure_call(settings, path, body, headers, with_models=True)


def _stereo_upload(tmp_path: Path, seconds: float) -> Path:
    onsets = [1.0 + 0.25 * i for i in range(int((seconds - 2) / 0.25)) if i % 16 < 13]
    breaths = tuple(range(5, int(seconds) - 5, 8))
    take = synth.synthetic_take(onsets, seconds=seconds, breaths_s=breaths)
    stereo = np.stack([take, 0.8 * take], axis=1)
    return synth.write_wav(tmp_path / f"upload-{seconds:g}.wav", stereo)


def _beat(storage_dir: Path, tmp_path: Path, seconds: float) -> str:
    drums, _ = synth.drum_pattern(
        140, int(seconds * 140 / 240), kicks=(0, 2.5), snares=(2,), hats_per_beat=4
    )
    stereo = np.stack([drums, drums], axis=1)
    return store_audio(storage_dir, tmp_path, stereo, "beat", f"memory-beat-{seconds:g}")


def _measure_length(
    settings: Settings, headers: dict[str, str], storage_dir: Path, tmp_path: Path, seconds: float
) -> list[Measured]:
    minutes = memory.minutes(seconds)
    upload = _stereo_upload(tmp_path, seconds)
    decoded = {
        subject: memory.decoded_mib(UPLOAD, max_decode_seconds(subject))
        for subject in ("take", "beat")
    }
    results: list[Measured] = []
    ingested: dict[str, CallMemory] = {}
    for subject in ("take", "beat"):
        body = {
            "subject": subject,
            "input_key": store(storage_dir, upload),
            "outputs": ingest_outputs(subject),
        }
        ingested[subject] = _call(settings, "/v1/ingest/audio", body, headers)
        growth = memory.INGEST_PER_DECODED_MIB.mib(decoded[subject])
        results.append(Measured(f"ingest {subject}", seconds, ingested[subject], growth))
    take_key = ingested["take"].body["processing"]["key"]
    beat_key = _beat(storage_dir, tmp_path, seconds)
    beat_body = {
        "analysis_id": ANALYSIS_ID,
        "input_key": beat_key,
        "outputs": {"data": new_key("analysis", "json")},
    }
    beat = _call(settings, "/v1/analyze/beat", beat_body, headers)
    results.append(Measured("beat", seconds, beat, memory.BEAT_PER_MINUTE.mib(minutes)))
    signal_body = {
        "analysis_id": ANALYSIS_ID,
        "input_key": take_key,
        "outputs": {"data": new_key("analysis", "json")},
        "original_lossless": True,
        "beat": {"processing_key": beat_key, "offset_ms": 0.0},
    }
    signal = _call(settings, "/v1/analyze/take/signal", signal_body, headers)
    growth = memory.TAKE_SIGNAL_PER_MINUTE.mib(minutes)
    results.append(Measured("take signal", seconds, signal, growth))
    bars = [
        {
            "ref": f"bar-{i}",
            "section_ref": f"s{i // 16}",
            "words": [{"pronunciations": [w]} for w in WORDS],
        }
        for i in range(int(seconds / 2))
    ]
    align_body = {"analysis_id": ANALYSIS_ID, "input_key": take_key, "bars": bars}
    align = _call(settings, "/v1/analyze/take/align", align_body, headers)
    growth = memory.TAKE_ALIGN_PER_MINUTE.mib(minutes)
    results.append(Measured("take align", seconds, align, growth))
    return results


@pytest.mark.bench
def test_every_call_stays_within_its_predicted_memory(
    settings: Settings, headers: dict[str, str], storage_dir: Path, tmp_path: Path
) -> None:
    worker = settings.model_copy(update={"model_dir": MODEL_DIR})
    results = [
        measured
        for seconds in LENGTHS_S
        for measured in _measure_length(worker, headers, storage_dir, tmp_path, seconds)
    ]
    print(f"\nMiB per call, fresh worker with models (budget {CALL_BUDGET_MIB:.0f}):")
    print("  call          min  startup   peak  growth  predicted  lock")
    for m in results:
        locked = "yes" if m.predicted_peak_mib > CALL_BUDGET_MIB else "no"
        print(
            f"  {m.name:12s} {m.seconds / 60:4.0f} {m.call.startup_mib:8.0f} "
            f"{m.call.peak_mib:6.0f} {m.call.growth_mib:7.0f} {m.predicted_growth_mib:10.0f}"
            f"  {locked}"
        )
    assert all(m.call.status == 200 for m in results), {
        m.name: m.call.body for m in results if m.call.status != 200
    }
    assert all(m.call.growth_mib <= m.predicted_growth_mib for m in results), [
        (m.name, m.seconds, round(m.call.growth_mib), round(m.predicted_growth_mib))
        for m in results
        if m.call.growth_mib > m.predicted_growth_mib
    ]
