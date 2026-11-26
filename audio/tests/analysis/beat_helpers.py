from pathlib import Path

import numpy as np
from fastapi.testclient import TestClient

from tests.fixtures import synth
from tests.helpers import new_key, post, store

ROUTE = "/v1/analyze/beat"


def analyse(
    client: TestClient,
    headers: dict[str, str],
    storage_dir: Path,
    tmp_path: Path,
    audio: np.ndarray,
    hints: dict | None = None,
    label: str | None = None,
) -> dict:
    stereo = np.stack([audio, audio], axis=1) if audio.ndim == 1 else audio
    source = synth.write_wav(tmp_path / f"beat-{label or 'x'}.wav", stereo, subtype="FLOAT")
    flac = synth.ffmpeg_encode(source, tmp_path / f"beat-{label or 'x'}.flac", "-sample_fmt", "s32")
    body = {
        "analysis_id": "6650f0c2a1b2c3d4e5f60718",
        "input_key": store(storage_dir, flac, "beat", label=f"{label}-in" if label else None),
        "outputs": {"data": new_key("analysis", "json", f"{label}-data" if label else None)},
        "hints": hints or {},
    }
    return post(client, ROUTE, body, headers)
