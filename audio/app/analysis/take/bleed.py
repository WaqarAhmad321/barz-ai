"""Beat bleed: the take cross-correlated with its beat around the offset, using the take's
pauses (where bleed dominates) when there are enough of them."""

from dataclasses import dataclass

import numpy as np
from scipy import signal

from app.analysis.take.frames import HOP, RATE, FrameFeatures

MIN_NORMALISED_PEAK = 0.15
MIN_PEAK_TO_MEDIAN = 6.0
FULL_CONFIDENCE_PEAK_TO_MEDIAN = 12.0
MIN_PAUSE_SHARE = 0.1


@dataclass(frozen=True)
class Bleed:
    detected: bool
    level_db: float | None
    measured_offset_ms: float | None
    normalised_peak: float
    peak_to_median: float
    confidence: float


def _pause_mask(take: np.ndarray, frames: FrameFeatures) -> np.ndarray:
    mask = np.repeat(~frames.active, HOP)[: take.size].astype(np.float32)
    if mask.size < take.size:
        mask = np.pad(mask, (0, take.size - mask.size), constant_values=1.0)
    return mask if mask.mean() >= MIN_PAUSE_SHARE else np.ones(take.size, dtype=np.float32)


def _masked_coefficient(take: np.ndarray, beat_window: np.ndarray, mask: np.ndarray) -> float:
    probe, reference = take * mask, beat_window * mask
    denominator = float(np.linalg.norm(probe) * np.linalg.norm(reference))
    return float(probe @ reference / denominator) if denominator > 0 else 0.0


def measure_bleed(
    take: np.ndarray,
    beat: np.ndarray,
    frames: FrameFeatures,
    offset_ms: float,
    search_s: float,
    vocal_level_dbfs: float | None,
) -> Bleed:
    """`take` and `beat` are 16 kHz mono; lag L means take[t] ~ beat[t + L]. The lag comes
    from the whole take (a looping beat is ambiguous within pauses alone); the normalised
    peak is measured over the pauses at that lag, where bleed is not masked by the vocal."""
    centre = round(offset_ms / 1000 * RATE)
    search = round(search_s * RATE)
    first = centre - search
    padded_beat = np.zeros(2 * search + take.size, dtype=np.float32)
    lo, hi = max(0, first), min(beat.size, first + padded_beat.size)
    if hi > lo:
        padded_beat[lo - first : hi - first] = beat[lo:hi]
    correlation = signal.correlate(padded_beat, take, mode="valid", method="fft")
    best = int(np.argmax(correlation))
    window = padded_beat[best : best + take.size]
    normalised = _masked_coefficient(take, window, _pause_mask(take, frames))
    median = float(np.median(np.abs(correlation))) or 1e-12
    ratio = float(correlation[best] / median)
    detected = normalised >= MIN_NORMALISED_PEAK and ratio >= MIN_PEAK_TO_MEDIAN
    if not detected:
        return Bleed(False, None, None, round(normalised, 3), round(ratio, 1), 0.0)
    shift = 0.0
    if 0 < best < correlation.size - 1:
        a, b, c = correlation[best - 1 : best + 2]
        curvature = a - 2 * b + c
        shift = 0.5 * (a - c) / curvature if curvature != 0 else 0.0
    lag_samples = first + best + shift
    window_energy = float(window.astype(np.float64) @ window)
    gain = correlation[best] / max(window_energy, 1e-12)
    bleed_rms = abs(gain) * float(np.sqrt(window_energy / take.size))
    level = None
    if vocal_level_dbfs is not None and bleed_rms > 0:
        level = round(20 * np.log10(bleed_rms) - vocal_level_dbfs, 1)
    confidence = min(1.0, ratio / FULL_CONFIDENCE_PEAK_TO_MEDIAN)
    return Bleed(
        True,
        level,
        round(lag_samples / RATE * 1000, 2),
        round(normalised, 3),
        round(ratio, 1),
        round(confidence, 3),
    )
