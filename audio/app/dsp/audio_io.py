"""DSP audio I/O: inputs are ingest FLAC copies or our own float WAV work files."""

from pathlib import Path
from typing import Literal

import numpy as np
import soundfile
import soxr
from scipy.io import wavfile

from app.core.audio_files import read_audio as read_samples
from app.core.errors import ErrorCode, ServiceError
from app.dsp.filters import Audio
from app.dsp.timeline import SESSION_RATE_HZ

FLAC_MAGIC = b"fLaC"
RIFF_MAGICS = (b"RIFF", b"RF64", b"BW64")
WAVE_TAG = b"WAVE"
SNIFF_BYTES = 12
SOXR_QUALITY = "VHQ"
MAX_INPUT_S = 600.0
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


def check_duration(frames: int, rate_hz: int) -> None:
    if frames == 0:
        raise ServiceError(ErrorCode.AUDIO_UNREADABLE, "The audio file holds no samples.")
    if frames > MAX_INPUT_S * rate_hz:
        raise ServiceError(ErrorCode.DURATION_OUT_OF_RANGE, "DSP inputs are limited to 10 minutes.")


def read_audio(path: Path) -> tuple[Audio, int]:
    """(channels, samples) float32 and the file's sample rate; FLAC and WAV only."""
    sniff_format(path)
    samples, rate = read_samples(path)
    check_duration(samples.shape[0], rate)
    return np.ascontiguousarray(samples.T, dtype=np.float32), rate


def resample(data: Audio, rate_hz: int, target_hz: int) -> Audio:
    """soxr VHQ, one channel at a time into one output array (no interleaved copies)."""
    if rate_hz == target_hz:
        return data
    rows = np.atleast_2d(data)
    first = soxr.resample(np.ascontiguousarray(rows[0]), rate_hz, target_hz, quality=SOXR_QUALITY)
    out = np.empty((rows.shape[0], first.size), dtype=first.dtype)
    out[0] = first
    del first
    for index in range(1, rows.shape[0]):
        out[index] = soxr.resample(
            np.ascontiguousarray(rows[index]), rate_hz, target_hz, quality=SOXR_QUALITY
        )
    return out


def conform(data: Audio, rate_hz: int, channels: Literal[1, 2]) -> Audio:
    """Session format: 48 kHz, mono (channel mean, float64) or stereo (mono duplicated, extras
    dropped, storage dtype kept)."""
    frames = np.atleast_2d(data)
    if channels == 1:
        shaped = frames.mean(axis=0, keepdims=True, dtype=np.float64)
    elif frames.shape[0] == 1:
        shaped = np.vstack([frames[0], frames[0]])
    else:
        shaped = frames[:2]
    return resample(shaped, rate_hz, SESSION_RATE_HZ)


class FileAudio:
    """A stem or beat file the mix reads in pieces. A 48 kHz file is read by seeking; any other
    rate is conformed whole once and kept until release()."""

    def __init__(self, path: Path, channels: Literal[1, 2] | None) -> None:
        sniff_format(path)
        info = soundfile.info(str(path))
        check_duration(info.frames, info.samplerate)
        self._path = path
        self._rate = info.samplerate
        self._file_channels = info.channels
        self._channels: int = channels or (1 if info.channels == 1 else 2)
        self._cache: Audio | None = None
        self._length = info.frames if info.samplerate == SESSION_RATE_HZ else None

    @property
    def channels(self) -> int:
        return self._channels

    @property
    def length(self) -> int:
        if self._length is None:
            self._length = self._conformed().shape[-1]
        return self._length

    def _shape(self, frames: Audio) -> Audio:
        if self._channels == 1:
            return frames.mean(axis=0, keepdims=True, dtype=np.float32)
        if frames.shape[0] == 1:
            return np.vstack([frames[0], frames[0]])
        return np.ascontiguousarray(frames[:2])

    def _conformed(self) -> Audio:
        if self._cache is None:
            data, rate = read_audio(self._path)
            self._cache = resample(self._shape(data), rate, SESSION_RATE_HZ)
        return self._cache

    def read(self, start: int, stop: int) -> Audio:
        if self._rate != SESSION_RATE_HZ:
            return self._conformed()[:, start:stop]
        frames, _ = soundfile.read(
            str(self._path), start=start, stop=stop, dtype="float32", always_2d=True
        )
        return self._shape(frames.T)

    def release(self) -> None:
        self._cache = None


def write_wav_float(path: Path, data: Audio, rate_hz: int) -> None:
    """32-bit float keeps samples above full scale, which integer formats clip silently.

    Written with scipy: libsndfile adds a timestamped PEAK chunk to float WAV files, which
    would make identical renders differ byte for byte.
    """
    frames = np.ascontiguousarray(np.atleast_2d(data).T, dtype=np.float32)
    with path.open("wb") as handle:
        wavfile.write(handle, rate_hz, frames)
