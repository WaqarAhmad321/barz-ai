"""Speed on a 3-minute take and beat (spec 9 bench targets for 4 vCPU, 2 threads per
worker). Run on the deploy machine: uv run pytest -m bench -s"""

import time
from pathlib import Path

import numpy as np
import pytest
from fastapi.testclient import TestClient

from app.analysis.runtime import load_analysis_models
from app.core.settings import Settings
from app.main import create_app
from tests.analysis.take_helpers import ANALYSIS_ID, store_audio
from tests.fixtures import synth
from tests.helpers import ingest_outputs, new_key, store

MODEL_DIR = Path(__file__).parents[2] / "models"
SECONDS = 180.0
TARGETS_S = {"ingest": 10.0, "beat": 20.0, "signal": 25.0, "align": 45.0, "delivery": 2.0}
WORDS = [
    ["M", "AE", "N"],
    ["T", "UU"],
    ["P", "AA", "R"],
    ["D", "I", "L"],
    ["S", "E"],
    ["G", "AA"],
    ["CH", "AA", "L"],
    ["B", "AA", "Z"],
]


def _timed(
    client: TestClient, path: str, body: dict, headers: dict[str, str]
) -> tuple[dict, float]:
    started = time.perf_counter()
    response = client.post(path, json=body, headers=headers)
    elapsed = time.perf_counter() - started
    assert response.status_code == 200, response.text
    return response.json(), elapsed


@pytest.mark.bench
def test_three_minute_take_and_beat(
    settings: Settings, headers: dict[str, str], storage_dir: Path, tmp_path: Path
) -> None:
    bench_settings = settings.model_copy(update={"model_dir": MODEL_DIR})
    timings: dict[str, float] = {}
    with TestClient(create_app(bench_settings, load_models=load_analysis_models)) as client:
        onsets = [1.0 + 0.25 * i for i in range(int((SECONDS - 2) / 0.25)) if i % 16 < 13]
        take = synth.synthetic_take(onsets, seconds=SECONDS, breaths_s=tuple(range(5, 175, 8)))
        source = synth.write_wav(tmp_path / "bench.wav", take)
        body = {
            "subject": "take",
            "input_key": store(storage_dir, source),
            "outputs": ingest_outputs("take"),
        }
        ingest, timings["ingest"] = _timed(client, "/v1/ingest/audio", body, headers)
        drums, _ = synth.drum_pattern(
            140, int(SECONDS * 140 / 240), kicks=(0, 2.5), snares=(2,), hats_per_beat=4
        )
        beat_key = store_audio(
            storage_dir, tmp_path, np.stack([drums, drums], axis=1), "beat", "bench-beat"
        )
        beat, timings["beat"] = _timed(
            client,
            "/v1/analyze/beat",
            {
                "analysis_id": ANALYSIS_ID,
                "input_key": beat_key,
                "outputs": {"data": new_key("analysis", "json")},
            },
            headers,
        )
        take_key = ingest["processing"]["key"]
        signal, timings["signal"] = _timed(
            client,
            "/v1/analyze/take/signal",
            {
                "analysis_id": ANALYSIS_ID,
                "input_key": take_key,
                "outputs": {"data": new_key("analysis", "json")},
                "original_lossless": True,
                "beat": {"processing_key": beat_key, "offset_ms": 0.0},
            },
            headers,
        )
        bars = [
            {
                "ref": f"bar-{i}",
                "section_ref": f"s{i // 16}",
                "words": [{"pronunciations": [w]} for w in WORDS],
            }
            for i in range(90)
        ]
        _, timings["align"] = _timed(
            client,
            "/v1/analyze/take/align",
            {"analysis_id": ANALYSIS_ID, "input_key": take_key, "bars": bars},
            headers,
        )
        _, timings["delivery"] = _timed(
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
                "alignment": None,
            },
            headers,
        )
    per_minute = {name: round(seconds / (SECONDS / 60), 2) for name, seconds in timings.items()}
    print("\nbench seconds for 3 min:", {k: round(v, 2) for k, v in timings.items()})
    print("bench seconds per audio minute:", per_minute)
    print(
        "take total (signal + align + delivery):",
        round(timings["signal"] + timings["align"] + timings["delivery"], 2),
    )
    assert all(timings[name] <= target for name, target in TARGETS_S.items()), timings
