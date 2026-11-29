import numpy as np

from app.core.blockwise import prefix_sums, squares, window_sums

CLIP_LEVEL = 0.999
CLIP_MIN_RUN = 3
SILENT_DB = -120.0
# Below this a frame is digital silence (zeros or 16-bit dither from muting or trimming), never a
# room or mic noise floor.
DIGITAL_SILENCE_DBFS = -90.0
CLIP_CHUNK_FRAMES = 1 << 20


def amp_to_db(value: np.ndarray | float, floor_db: float = SILENT_DB) -> np.ndarray:
    with np.errstate(divide="ignore"):
        db = 20 * np.log10(np.maximum(np.asarray(value, dtype=np.float64), 1e-12))
    return np.maximum(db, floor_db)


def power_to_db(value: np.ndarray | float, floor_db: float = SILENT_DB) -> np.ndarray:
    with np.errstate(divide="ignore"):
        db = 10 * np.log10(np.maximum(np.asarray(value, dtype=np.float64), 1e-24))
    return np.maximum(db, floor_db)


def frame_rms(x: np.ndarray, frame: int, hop: int | None = None) -> np.ndarray:
    """RMS of consecutive frames (the last partial frame is dropped), from running sums of
    squares taken block by block."""
    step = hop or frame
    if x.size < frame:
        return np.empty(0)
    starts = np.arange(0, x.size - frame + 1, step)
    return np.sqrt(window_sums(squares(x), starts, frame) / frame)


def energy_rise(x: np.ndarray, window: int) -> np.ndarray:
    """Energy of the next `window` samples minus energy of the previous `window`, at every
    sample (both clipped at the signal's ends), from one running sum of squares."""
    n = x.size
    width = min(window, n)
    cumulative = prefix_sums(squares(x), n)
    ahead = np.empty(n, dtype=np.float64)
    np.subtract(cumulative[width:n], cumulative[: n - width], out=ahead[: n - width])
    np.subtract(cumulative[n], cumulative[n - width : n], out=ahead[n - width :])
    behind = np.empty(n, dtype=np.float64)
    np.subtract(cumulative[width:n], cumulative[: n - width], out=behind[width:])
    np.subtract(cumulative[:width], cumulative[0], out=behind[:width])
    return np.subtract(ahead, behind, out=ahead)


def _clip_mask(samples: np.ndarray) -> np.ndarray:
    hot = np.empty(samples.shape[0], dtype=bool)
    for start in range(0, samples.shape[0], CLIP_CHUNK_FRAMES):
        chunk = np.abs(samples[start : start + CLIP_CHUNK_FRAMES]) >= CLIP_LEVEL
        hot[start : start + chunk.shape[0]] = chunk if chunk.ndim == 1 else chunk.any(axis=1)
    return hot


def clip_runs(samples: np.ndarray) -> tuple[np.ndarray, np.ndarray]:
    """Starts and lengths (samples) of runs of 3 or more samples at |x| >= 0.999, on any
    channel; computed in chunks so a long multichannel input costs one byte a frame."""
    hot = _clip_mask(samples)
    if not hot.any():
        return np.empty(0, dtype=np.int64), np.empty(0, dtype=np.int64)
    edges = np.diff(hot.view(np.int8), prepend=np.int8(0), append=np.int8(0))
    starts = np.flatnonzero(edges == 1)
    lengths = np.flatnonzero(edges == -1) - starts
    long_enough = lengths >= CLIP_MIN_RUN
    return starts[long_enough], lengths[long_enough]
