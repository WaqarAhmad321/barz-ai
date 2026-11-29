from pathlib import Path

import numpy as np
from fastapi.testclient import TestClient

from tests.fixtures import synth
from tests.helpers import new_key, post, store

SIGNAL_ROUTE = "/v1/analyze/take/signal"
ANALYSIS_ID = "6650f0c2a1b2c3d4e5f60719"


def store_audio(storage_dir: Path, tmp_path: Path, audio: np.ndarray, kind: str, label: str) -> str:
    source = synth.write_wav(tmp_path / f"{label}.wav", audio, subtype="FLOAT")
    flac = synth.ffmpeg_encode(source, tmp_path / f"{label}.flac", "-sample_fmt", "s32")
    return store(storage_dir, flac, kind, label=f"{label}-in")


def signal(
    client: TestClient,
    headers: dict[str, str],
    storage_dir: Path,
    tmp_path: Path,
    take: np.ndarray,
    *,
    beat: np.ndarray | None = None,
    offset_ms: float = 0.0,
    contains_beat: bool = False,
    lossless: bool = True,
    key: dict | None = None,
    label: str = "take",
) -> dict:
    body: dict = {
        "analysis_id": ANALYSIS_ID,
        "input_key": store_audio(storage_dir, tmp_path, take, "take", label),
        "outputs": {"data": new_key("analysis", "json", f"{label}-signal-data")},
        "original_lossless": lossless,
    }
    if beat is not None:
        body["beat"] = {
            "processing_key": store_audio(storage_dir, tmp_path, beat, "beat", f"{label}-beat"),
            "offset_ms": offset_ms,
            "contains_beat": contains_beat,
            "key": key,
        }
    return post(client, SIGNAL_ROUTE, body, headers)
