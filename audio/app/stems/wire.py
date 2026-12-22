"""The audio format between the audio service and the GPU splitter: one 16-bit FLAC body, scaled
to full range, with the scale in a header so peaks over 1.0 survive. Stems travel together as
one 8-channel file. Both ends import this module."""

import io
from dataclasses import dataclass

import numpy as np
import soundfile as sf

SEPARATE_PATH = "/separate"
HEALTH_PATH = "/health"
FLAC_MEDIA_TYPE = "audio/flac"
SCALE_HEADER = "X-Audio-Scale"
STEMS_HEADER = "X-Stems"
WIRE_SUBTYPE = "PCM_16"


@dataclass(frozen=True)
class ScaledFlac:
    data: bytes
    scale: float


def encode(channels_first: np.ndarray, sample_rate: int) -> ScaledFlac:
    peak = float(np.max(np.abs(channels_first)))
    scale = peak if peak > 0 else 1.0
    buffer = io.BytesIO()
    sf.write(buffer, (channels_first / scale).T, sample_rate, format="FLAC", subtype=WIRE_SUBTYPE)
    return ScaledFlac(buffer.getvalue(), scale)


def decode(flac: ScaledFlac) -> tuple[np.ndarray, int]:
    """Float32 (channels, frames) and the sample rate."""
    samples, sample_rate = sf.read(io.BytesIO(flac.data), dtype="float32", always_2d=True)
    samples *= np.float32(flac.scale)
    return samples.T, sample_rate


def encode_stems(stems: dict[str, np.ndarray], sample_rate: int) -> tuple[ScaledFlac, str]:
    """The stems stacked into one file, and their names in channel order for `STEMS_HEADER`."""
    return encode(np.concatenate(list(stems.values())), sample_rate), ",".join(stems)


def unstack_stems(stacked: np.ndarray, names: list[str]) -> dict[str, np.ndarray]:
    return dict(zip(names, np.split(stacked, len(names)), strict=True))
