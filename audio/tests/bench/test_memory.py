"""Peak memory per call for the largest allowed input, a 10-minute stereo take and beat, each
call in a fresh process (spec §6: every endpoint under 1.5 GB). Run on the deploy machine:
uv run pytest -m bench -s"""

from pathlib import Path

import numpy as np
import pytest

from app.core.settings import Settings
from tests.analysis.take_helpers import ANALYSIS_ID, store_audio
from tests.fixtures import synth
from tests.helpers import ingest_outputs, new_key, store
from tests.memory import CallMemory, measure_call

MODEL_DIR = Path(__file__).parents[2] / "models"
SECONDS = 600.0
BUDGET_MIB = 1536.0
WORDS = [["M", "AE", "N"], ["T", "UU"], ["P", "AA", "R"], ["D", "I", "L"], ["S", "E"]]


def _stereo_take(tmp_path: Path) -> Path:
    onsets = [1.0 + 0.25 * i for i in range(int((SECONDS - 2) / 0.25)) if i % 16 < 13]
    take = synth.synthetic_take(onsets, seconds=SECONDS, breaths_s=tuple(range(5, 595, 8)))
    return synth.write_wav(tmp_path / "take.wav", np.stack([take, 0.8 * take], axis=1))


def _beat(storage_dir: Path, tmp_path: Path) -> str:
    drums, _ = synth.drum_pattern(
        140, int(SECONDS * 140 / 240), kicks=(0, 2.5), snares=(2,), hats_per_beat=4
    )
    stereo = np.stack([drums, drums], axis=1)
    return store_audio(storage_dir, tmp_path, stereo, "beat", "memory-beat")


@pytest.mark.bench
def test_ten_minute_stereo_calls_stay_under_the_memory_budget(
    settings: Settings, headers: dict[str, str], storage_dir: Path, tmp_path: Path
) -> None:
    calls: dict[str, CallMemory] = {}
    ingest_body = {
        "subject": "take",
        "input_key": store(storage_dir, _stereo_take(tmp_path)),
        "outputs": ingest_outputs("take"),
    }
    calls["ingest"] = measure_call(settings, "/v1/ingest/audio", ingest_body, headers)
    take_key = calls["ingest"].body["processing"]["key"]
    beat_key = _beat(storage_dir, tmp_path)
    beat_body = {
        "analysis_id": ANALYSIS_ID,
        "input_key": beat_key,
        "outputs": {"data": new_key("analysis", "json")},
    }
    calls["beat"] = measure_call(settings, "/v1/analyze/beat", beat_body, headers)
    signal_body = {
        "analysis_id": ANALYSIS_ID,
        "input_key": take_key,
        "outputs": {"data": new_key("analysis", "json")},
        "original_lossless": True,
        "beat": {"processing_key": beat_key, "offset_ms": 0.0},
    }
    calls["signal"] = measure_call(settings, "/v1/analyze/take/signal", signal_body, headers)
    bars = [
        {
            "ref": f"bar-{i}",
            "section_ref": f"s{i // 16}",
            "words": [{"pronunciations": [w]} for w in WORDS],
        }
        for i in range(300)
    ]
    align_body = {"analysis_id": ANALYSIS_ID, "input_key": take_key, "bars": bars}
    model_settings = settings.model_copy(update={"model_dir": MODEL_DIR})
    calls["align"] = measure_call(
        model_settings, "/v1/analyze/take/align", align_body, headers, with_models=True
    )
    print("\nmemory MiB for 10 min stereo (startup -> peak, growth):")
    for name, call in calls.items():
        print(f"  {name}: {call.startup_mib:.0f} -> {call.peak_mib:.0f} (+{call.growth_mib:.0f})")
    assert all(call.status == 200 for call in calls.values()), {
        name: call.body for name, call in calls.items() if call.status != 200
    }
    assert all(call.peak_mib < BUDGET_MIB for call in calls.values())
