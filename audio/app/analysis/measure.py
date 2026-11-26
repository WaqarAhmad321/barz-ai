import numpy as np

CLIP_LEVEL = 0.999
CLIP_MIN_RUN = 3
SILENT_DB = -120.0


def amp_to_db(value: np.ndarray | float, floor_db: float = SILENT_DB) -> np.ndarray:
    with np.errstate(divide="ignore"):
        db = 20 * np.log10(np.maximum(np.asarray(value, dtype=np.float64), 1e-12))
    return np.maximum(db, floor_db)


def power_to_db(value: np.ndarray | float, floor_db: float = SILENT_DB) -> np.ndarray:
    with np.errstate(divide="ignore"):
        db = 10 * np.log10(np.maximum(np.asarray(value, dtype=np.float64), 1e-24))
    return np.maximum(db, floor_db)


def frame_rms(x: np.ndarray, frame: int, hop: int | None = None) -> np.ndarray:
    """RMS of consecutive frames (the last partial frame is dropped)."""
    step = hop or frame
    if x.size < frame:
        return np.empty(0)
    squared = np.concatenate([[0.0], np.cumsum(x.astype(np.float64) ** 2)])
    starts = np.arange(0, x.size - frame + 1, step)
    return np.sqrt((squared[starts + frame] - squared[starts]) / frame)


def clip_runs(samples: np.ndarray) -> list[tuple[int, int]]:
    """(start, length) of runs of 3 or more samples at |x| >= 0.999, on any channel."""
    data = samples if samples.ndim == 1 else np.abs(samples).max(axis=1)
    hot = np.abs(data) >= CLIP_LEVEL
    if not hot.any():
        return []
    edges = np.diff(np.concatenate([[0], hot.astype(np.int8), [0]]))
    starts = np.flatnonzero(edges == 1)
    ends = np.flatnonzero(edges == -1)
    return [
        (int(s), int(e - s)) for s, e in zip(starts, ends, strict=True) if e - s >= CLIP_MIN_RUN
    ]
