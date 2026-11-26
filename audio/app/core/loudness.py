"""ITU-R BS.1770-4 loudness, EBU Tech 3342 loudness range and 4x oversampled true peak."""

import math
import warnings

import numpy as np
import pyloudnorm
from scipy import signal

ABSOLUTE_GATE_LUFS = -70.0
RELATIVE_GATE_LU = -10.0
LRA_RELATIVE_GATE_LU = -20.0
LRA_LOW_PERCENTILE = 10
LRA_HIGH_PERCENTILE = 95
MOMENTARY_WINDOW_S = 0.4
SHORT_TERM_WINDOW_S = 3.0
CURVE_HOP_S = 0.1
LOUDNESS_OFFSET = -0.691
TRUE_PEAK_OVERSAMPLING = 4
TRUE_PEAK_CHUNK = 1 << 18
TRUE_PEAK_PAD = 64
SILENT_DB = -120.0


def _as_2d(samples: np.ndarray) -> np.ndarray:
    return samples[:, None] if samples.ndim == 1 else samples


def to_db(value: float, floor_db: float = SILENT_DB) -> float:
    return 20 * math.log10(value) if value > 0 else floor_db


def power_to_lufs(power: np.ndarray) -> np.ndarray:
    with np.errstate(divide="ignore"):
        return LOUDNESS_OFFSET + 10 * np.log10(power)


def integrated_lufs(samples: np.ndarray, sample_rate: int) -> float | None:
    """Gated integrated loudness through pyloudnorm; None for silence or under 0.4 s."""
    data = _as_2d(samples)
    if data.shape[0] < int(MOMENTARY_WINDOW_S * sample_rate):
        return None
    with warnings.catch_warnings():
        warnings.simplefilter("ignore")
        value = float(pyloudnorm.Meter(sample_rate).integrated_loudness(data))
    return value if math.isfinite(value) and value > ABSOLUTE_GATE_LUFS else None


def k_weighted_power(samples: np.ndarray, sample_rate: int) -> np.ndarray:
    """Per-sample K-weighted power summed over channels (BS.1770 channel gains are 1 for L/R)."""
    meter = pyloudnorm.Meter(sample_rate)
    data = _as_2d(samples)
    power = np.zeros(data.shape[0], dtype=np.float64)
    for channel in range(data.shape[1]):
        weighted = data[:, channel].astype(np.float64)
        for stage in meter._filters.values():
            weighted = signal.lfilter(stage.b, stage.a, weighted)
        power += weighted * weighted
    return power


def windowed_lufs(
    power: np.ndarray, sample_rate: int, window_s: float, hop_s: float = CURVE_HOP_S
) -> np.ndarray:
    """Loudness of each `window_s` window every `hop_s`, windows ending at hop multiples."""
    window = round(window_s * sample_rate)
    hop = round(hop_s * sample_rate)
    if power.size < window:
        return np.empty(0)
    cumulative = np.concatenate([[0.0], np.cumsum(power)])
    ends = np.arange(window, power.size + 1, hop)
    mean_power = (cumulative[ends] - cumulative[ends - window]) / window
    return power_to_lufs(np.maximum(mean_power, 0.0))


def loudness_range_lu(short_term: np.ndarray) -> float | None:
    gated = short_term[short_term >= ABSOLUTE_GATE_LUFS]
    if gated.size == 0:
        return None
    mean_power = np.mean(10 ** (gated / 10))
    relative = 10 * np.log10(mean_power) + LRA_RELATIVE_GATE_LU
    kept = gated[gated >= relative]
    if kept.size == 0:
        return None
    high, low = np.percentile(kept, [LRA_HIGH_PERCENTILE, LRA_LOW_PERCENTILE])
    return float(high - low)


def sample_peak_dbfs(samples: np.ndarray) -> float:
    return to_db(float(np.max(np.abs(samples))) if samples.size else 0.0)


def true_peak_dbtp(samples: np.ndarray) -> float:
    """Inter-sample peak from 4x polyphase oversampling, in chunks to bound memory."""
    data = _as_2d(samples)
    peak = 0.0
    for channel in range(data.shape[1]):
        x = data[:, channel]
        for start in range(0, x.size, TRUE_PEAK_CHUNK):
            lo = max(0, start - TRUE_PEAK_PAD)
            hi = min(x.size, start + TRUE_PEAK_CHUNK + TRUE_PEAK_PAD)
            upsampled = signal.resample_poly(x[lo:hi].astype(np.float64), TRUE_PEAK_OVERSAMPLING, 1)
            keep_from = (start - lo) * TRUE_PEAK_OVERSAMPLING
            keep_to = (
                keep_from + (min(x.size, start + TRUE_PEAK_CHUNK) - start) * TRUE_PEAK_OVERSAMPLING
            )
            peak = max(peak, float(np.max(np.abs(upsampled[keep_from:keep_to]))))
    return to_db(max(peak, float(np.max(np.abs(data))) if data.size else 0.0))
