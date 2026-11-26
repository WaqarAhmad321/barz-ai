import json
from pathlib import Path

import numpy as np
import soundfile as sf

from app.core.errors import ErrorCode, ServiceError
from app.core.storage import Storage, WrittenFile, sha256_file

PEAKS_PER_SECOND = 100
PEAK_DECIMALS = 3
DITHER_SEED = 20261126
INT16_FULL_SCALE = 32768
INT24_FULL_SCALE = 8388608
INT24_TO_INT32_SHIFT = 8
FLAC_SUBTYPE_BY_DEPTH = {16: "PCM_16", 24: "PCM_24"}


def read_audio(path: Path) -> tuple[np.ndarray, int]:
    """Reads a working FLAC (or any libsndfile format) as float32 (frames, channels)."""
    try:
        samples, sample_rate = sf.read(path, dtype="float32", always_2d=True)
    except (sf.LibsndfileError, RuntimeError):
        raise ServiceError(
            ErrorCode.AUDIO_UNREADABLE, "The working audio file could not be read."
        ) from None
    return samples, int(sample_rate)


def read_mono(path: Path) -> tuple[np.ndarray, int]:
    samples, sample_rate = read_audio(path)
    return samples.mean(axis=1).astype(np.float32), sample_rate


def quantize_16_tpdf(samples: np.ndarray) -> np.ndarray:
    """16-bit with triangular dither from a fixed seed, so equal input gives equal output."""
    rng = np.random.default_rng(DITHER_SEED)
    noise = rng.random(samples.shape) - rng.random(samples.shape)
    scaled = np.asarray(samples, dtype=np.float64) * INT16_FULL_SCALE + noise
    return np.clip(np.round(scaled), -INT16_FULL_SCALE, INT16_FULL_SCALE - 1).astype(np.int16)


def quantize_24(samples: np.ndarray) -> np.ndarray:
    scaled = np.round(np.asarray(samples, dtype=np.float64) * INT24_FULL_SCALE)
    clipped = np.clip(scaled, -INT24_FULL_SCALE, INT24_FULL_SCALE - 1).astype(np.int32)
    return clipped << INT24_TO_INT32_SHIFT


def write_flac(samples: np.ndarray, sample_rate: int, path: Path, bit_depth: int) -> None:
    if bit_depth not in FLAC_SUBTYPE_BY_DEPTH:
        raise ValueError(f"unsupported FLAC bit depth {bit_depth}")
    data = quantize_16_tpdf(samples) if bit_depth == 16 else quantize_24(samples)
    sf.write(path, data, sample_rate, format="FLAC", subtype=FLAC_SUBTYPE_BY_DEPTH[bit_depth])


def compute_peaks(samples: np.ndarray, sample_rate: int) -> list[float]:
    """Max absolute value per 10 ms window across channels, rounded to 3 decimals."""
    magnitude = np.abs(samples).max(axis=1) if samples.ndim == 2 else np.abs(samples)
    window = sample_rate // PEAKS_PER_SECOND
    count = -(-magnitude.size // window)
    padded = np.zeros(count * window, dtype=np.float32)
    padded[: magnitude.size] = magnitude
    peaks = np.minimum(padded.reshape(count, window).max(axis=1), 1.0)
    return [round(float(value), PEAK_DECIMALS) for value in peaks]


def peaks_document(samples: np.ndarray, sample_rate: int) -> dict[str, object]:
    frames = samples.shape[0]
    return {
        "version": 1,
        "peaks_per_second": PEAKS_PER_SECOND,
        "duration_ms": round(frames * 1000 / sample_rate, 3),
        "data": compute_peaks(samples, sample_rate),
    }


def write_flac_output(
    storage: Storage, key: str, samples: np.ndarray, sample_rate: int, bit_depth: int
) -> WrittenFile:
    with storage.atomic_output(key) as temp:
        write_flac(samples, sample_rate, temp, bit_depth)
        written = WrittenFile(key=key, bytes=temp.stat().st_size, sha256=sha256_file(temp))
    return written


def write_json_output(storage: Storage, key: str, payload: object) -> WrittenFile:
    encoded = json.dumps(payload, separators=(",", ":"), allow_nan=False).encode()
    with storage.atomic_output(key) as temp:
        temp.write_bytes(encoded)
        written = WrittenFile(key=key, bytes=len(encoded), sha256=sha256_file(temp))
    return written
