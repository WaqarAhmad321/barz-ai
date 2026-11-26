import json
from pathlib import Path

import numpy as np
import soundfile as sf

from app.core.errors import ErrorCode, ServiceError
from app.core.storage import Storage, WrittenFile, sha256_file

PEAKS_PER_SECOND = 100
PEAK_DECIMALS = 3
PEAK_BLOCK_WINDOWS = 4096
DITHER_SEED = 20261126
INT16_FULL_SCALE = 32768
INT24_FULL_SCALE = 8388608
INT24_TO_INT32_SHIFT = 8
FLAC_SUBTYPE_BY_DEPTH = {16: "PCM_16", 24: "PCM_24"}
QUANTIZE_CHUNK = 1 << 20
READ_BLOCK_FRAMES = 1 << 20


def _unreadable() -> ServiceError:
    return ServiceError(ErrorCode.AUDIO_UNREADABLE, "The working audio file could not be read.")


def read_audio(path: Path) -> tuple[np.ndarray, int]:
    """Reads a working FLAC (or any libsndfile format) as float32 (frames, channels)."""
    try:
        samples, sample_rate = sf.read(path, dtype="float32", always_2d=True)
    except (sf.LibsndfileError, RuntimeError):
        raise _unreadable() from None
    return samples, int(sample_rate)


def audio_seconds(path: Path) -> float:
    """Duration from the file's header; for the working FLACs ingest writes it is exact."""
    try:
        info = sf.info(path)
    except (sf.LibsndfileError, RuntimeError):
        raise _unreadable() from None
    return info.frames / info.samplerate


def read_mono(path: Path) -> tuple[np.ndarray, int]:
    """The channel average as float32, read block by block so a stereo file never sits in
    memory whole; a file whose data disagrees with its header's frame count is unreadable."""
    try:
        with sf.SoundFile(path) as source:
            mono = np.empty(source.frames, dtype=np.float32)
            position = 0
            for block in source.blocks(READ_BLOCK_FRAMES, dtype="float32", always_2d=True):
                mono[position : position + block.shape[0]] = block.mean(axis=1)
                position += block.shape[0]
            sample_rate = int(source.samplerate)
    except (sf.LibsndfileError, RuntimeError, ValueError):
        raise _unreadable() from None
    if position != mono.size:
        raise _unreadable()
    return mono, sample_rate


def quantize_16_tpdf(samples: np.ndarray) -> np.ndarray:
    """16-bit with triangular dither from a fixed seed, so equal input gives equal output."""
    rng = np.random.default_rng(DITHER_SEED)
    flat = np.asarray(samples, dtype=np.float32).reshape(-1)
    out = np.empty(flat.size, dtype=np.int16)
    for start in range(0, flat.size, QUANTIZE_CHUNK):
        chunk = flat[start : start + QUANTIZE_CHUNK]
        noise = rng.random(chunk.size, dtype=np.float32) - rng.random(chunk.size, dtype=np.float32)
        scaled = np.round(chunk * np.float32(INT16_FULL_SCALE) + noise)
        out[start : start + chunk.size] = np.clip(scaled, -INT16_FULL_SCALE, INT16_FULL_SCALE - 1)
    return out.reshape(np.shape(samples))


def quantize_24(samples: np.ndarray) -> np.ndarray:
    flat = np.asarray(samples, dtype=np.float32).reshape(-1)
    out = np.empty(flat.size, dtype=np.int32)
    for start in range(0, flat.size, QUANTIZE_CHUNK):
        chunk = flat[start : start + QUANTIZE_CHUNK].astype(np.float64)
        scaled = np.clip(
            np.round(chunk * INT24_FULL_SCALE), -INT24_FULL_SCALE, INT24_FULL_SCALE - 1
        )
        out[start : start + chunk.size] = scaled.astype(np.int32) << INT24_TO_INT32_SHIFT
    return out.reshape(np.shape(samples))


def write_flac(samples: np.ndarray, sample_rate: int, path: Path, bit_depth: int) -> None:
    if bit_depth not in FLAC_SUBTYPE_BY_DEPTH:
        raise ValueError(f"unsupported FLAC bit depth {bit_depth}")
    data = quantize_16_tpdf(samples) if bit_depth == 16 else quantize_24(samples)
    sf.write(path, data, sample_rate, format="FLAC", subtype=FLAC_SUBTYPE_BY_DEPTH[bit_depth])


def compute_peaks(samples: np.ndarray, sample_rate: int) -> list[float]:
    """Max absolute value per 10 ms window across channels, rounded to 3 decimals; computed a
    block of whole windows at a time."""
    data = samples if samples.ndim == 2 else samples[:, None]
    window = sample_rate // PEAKS_PER_SECOND
    peaks = np.empty(-(-data.shape[0] // window), dtype=np.float32)
    step = window * PEAK_BLOCK_WINDOWS
    for start in range(0, data.shape[0], step):
        magnitude = np.abs(data[start : start + step]).max(axis=1)
        count = -(-magnitude.size // window)
        padded = np.zeros(count * window, dtype=np.float32)
        padded[: magnitude.size] = magnitude
        first = start // window
        peaks[first : first + count] = padded.reshape(count, window).max(axis=1)
    return [round(float(value), PEAK_DECIMALS) for value in np.minimum(peaks, 1.0)]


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
