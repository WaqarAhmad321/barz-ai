from pathlib import Path

import numpy as np
import soundfile as sf

from app.stems.models import STEM_NAMES
from tests.helpers import new_key

SPLIT = "/v1/stems/split"
MIXDOWN = "/v1/stems/mixdown"
INPUT_RATE = 44_100
OUTPUT_RATE = 48_000
# A stem's share of the input, so each fake stem is a known, distinct signal.
STEM_GAIN = {"vocals": 0.5, "drums": 0.25, "bass": 0.15, "other": 0.1}


class StubSeparator:
    """Stands in for Demucs: each stem is the input scaled by its STEM_GAIN."""

    def __init__(self) -> None:
        self.inputs: list[np.ndarray] = []

    def separate(self, stereo: np.ndarray) -> dict[str, np.ndarray]:
        self.inputs.append(stereo)
        return {name: stereo * np.float32(gain) for name, gain in STEM_GAIN.items()}


def tone_wav(folder: Path, seconds: float, channels: int = 2, rate: int = INPUT_RATE) -> Path:
    t = np.arange(int(seconds * rate)) / rate
    wave = (0.8 * np.sin(2 * np.pi * 220 * t)).astype(np.float32)
    path = folder / f"tone-{seconds}-{channels}.wav"
    sf.write(path, np.stack([wave] * channels, axis=1), rate, subtype="FLOAT")
    return path


def split_body(input_key: str, max_duration_s: int = 360) -> dict:
    return {
        "input_key": input_key,
        "max_duration_s": max_duration_s,
        "outputs": {
            name: {"audio": new_key("stem", "flac"), "peaks": new_key("stem", "json")}
            for name in STEM_NAMES
        },
    }
