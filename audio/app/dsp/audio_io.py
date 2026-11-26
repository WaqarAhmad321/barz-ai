"""DSP audio I/O: inputs are ingest FLAC copies or our own float WAV work files."""

from pathlib import Path
from typing import Literal

import numpy as np
import soundfile
import soxr

from app.core.audio_files import read_audio as read_samples
from app.core.errors import ErrorCode, ServiceError
from app.dsp.filters import Audio
from app.dsp.timeline import SESSION_RATE_HZ

FLAC_MAGIC = b"fLaC"
RIFF_MAGICS = (b"RIFF", b"RF64", b"BW64")
WAVE_TAG = b"WAVE"
SNIFF_BYTES = 12
SOXR_QUALITY = "VHQ"
UNSUPPORTED_DETAIL = (
    "DSP inputs must be the ingest FLAC copy or a DSP WAV work file; this file is {kind}. "
    "Send the take's or beat's processing copy instead."
)


def sniff_format(path: Path) -> Literal["FLAC", "WAV"]:
    with path.open("rb") as handle:
        head = handle.read(SNIFF_BYTES)
    if head.startswith(FLAC_MAGIC):
        return "FLAC"
    if head[:4] in RIFF_MAGICS and head[8:12] == WAVE_TAG:
        return "WAV"
    raise ServiceError(
        ErrorCode.UNSUPPORTED_AUDIO_FORMAT, UNSUPPORTED_DETAIL.format(kind=_describe(head))
    )


def _describe(head: bytes) -> str:
    if head.startswith(b"\x1a\x45\xdf\xa3"):
        return "WebM/Matroska (Opus)"
    if head.startswith(b"OggS"):
        return "Ogg (Opus or Vorbis)"
    if head.startswith(b"ID3") or head[:2] in (b"\xff\xfb", b"\xff\xf3", b"\xff\xf2"):
        return "MP3"
    if head[4:8] == b"ftyp":
        return "MP4/AAC"
    return "not a recognised audio file"


def read_audio(path: Path) -> tuple[Audio, int]:
    """(channels, samples) float64 and the file's sample rate; FLAC and WAV only."""
    sniff_format(path)
    samples, rate = read_samples(path)
    if samples.shape[0] == 0:
        raise ServiceError(ErrorCode.AUDIO_UNREADABLE, "The audio file holds no samples.")
    return np.ascontiguousarray(samples.T, dtype=np.float64), rate


def resample(data: Audio, rate_hz: int, target_hz: int) -> Audio:
    if rate_hz == target_hz:
        return data
    out = soxr.resample(np.ascontiguousarray(data.T), rate_hz, target_hz, quality=SOXR_QUALITY)
    return np.ascontiguousarray(np.atleast_2d(out.T if out.ndim == 2 else out))


def conform(data: Audio, rate_hz: int, channels: Literal[1, 2]) -> Audio:
    """Session format: 48 kHz, mono (channel mean) or stereo (mono duplicated, extras dropped)."""
    frames = np.atleast_2d(data)
    if channels == 1:
        shaped = frames.mean(axis=0, keepdims=True)
    elif frames.shape[0] == 1:
        shaped = np.vstack([frames[0], frames[0]])
    else:
        shaped = frames[:2]
    return resample(shaped, rate_hz, SESSION_RATE_HZ)


def _write(path: Path, data: Audio, rate_hz: int, subtype: str) -> None:
    frames = np.ascontiguousarray(np.atleast_2d(data).T)
    soundfile.write(path, frames, rate_hz, format="WAV", subtype=subtype)


def write_wav24(path: Path, data: Audio, rate_hz: int) -> None:
    _write(path, np.clip(data, -1.0, 1.0), rate_hz, "PCM_24")


def write_wav_float(path: Path, data: Audio, rate_hz: int) -> None:
    """32-bit float keeps samples above full scale, which integer formats clip silently."""
    _write(path, data.astype(np.float32), rate_hz, "FLOAT")
