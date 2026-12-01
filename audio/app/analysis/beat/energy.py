"""Per-measure energy (loudness, spectral flux and onset density) and vocal room."""

import numpy as np
import pyloudnorm
from scipy import signal

from app.core.loudness import power_to_lufs

LOUDNESS_FLOOR_LUFS = -40.0
LOUDNESS_SPAN_LU = 34.0
FLUX_REFERENCE = 4.0
DENSITY_REFERENCE_PER_S = 8.0
LOUDNESS_WEIGHT = 0.5
FLUX_WEIGHT = 0.25
DENSITY_WEIGHT = 0.25
VOCAL_BAND_HZ = (1000.0, 4000.0)


def measure_bounds(downbeats_s: np.ndarray, period_s: float, duration_s: float) -> np.ndarray:
    """(start, end) seconds of each measure from its downbeat to the next."""
    ends = np.append(downbeats_s[1:], downbeats_s[-1] + 4 * period_s)
    return np.stack([downbeats_s, np.minimum(ends, duration_s)], axis=1)


def _frames_in(bounds: np.ndarray, fps: float, total: int) -> list[slice]:
    return [
        slice(
            min(total - 1, int(start * fps)), max(int(start * fps) + 1, min(total, int(end * fps)))
        )
        for start, end in bounds
    ]


def measure_energy(
    bounds: np.ndarray,
    kw_power: np.ndarray,
    sr_power: int,
    oenv: np.ndarray,
    onset_times_s: np.ndarray,
    fps: float,
) -> tuple[np.ndarray, float]:
    """Relative energy per measure (0 to 1 within the beat) and the beat's mean on fixed
    reference ranges (comparable across beats)."""
    loudness = np.array(
        [
            float(
                power_to_lufs(np.array([kw_power[int(s * sr_power) : int(e * sr_power)].mean()]))[0]
            )
            if e > s
            else LOUDNESS_FLOOR_LUFS
            for s, e in bounds
        ]
    )
    flux = np.array([oenv[frames].mean() for frames in _frames_in(bounds, fps, oenv.size)])
    density = np.array(
        [np.sum((onset_times_s >= s) & (onset_times_s < e)) / max(e - s, 1e-3) for s, e in bounds]
    )
    absolute = (
        LOUDNESS_WEIGHT * np.clip((loudness - LOUDNESS_FLOOR_LUFS) / LOUDNESS_SPAN_LU, 0, 1)
        + FLUX_WEIGHT * np.clip(flux / FLUX_REFERENCE, 0, 1)
        + DENSITY_WEIGHT * np.clip(density / DENSITY_REFERENCE_PER_S, 0, 1)
    )
    spread = absolute.max() - absolute.min()
    relative = (
        (absolute - absolute.min()) / spread if spread > 1e-6 else np.full_like(absolute, 0.5)
    )
    return relative, float(absolute.mean())


def k_weighting_response(freqs: np.ndarray, sr: int) -> np.ndarray:
    meter = pyloudnorm.Meter(sr)
    response = np.ones_like(freqs)
    for stage in meter._filters.values():
        _, h = signal.freqz(stage.b, stage.a, worN=freqs, fs=sr)
        response *= np.abs(h) ** 2
    return response


def vocal_band_density(
    power_spec: np.ndarray, freqs: np.ndarray, sr: int, bounds: np.ndarray, fps: float
) -> np.ndarray:
    weighted = power_spec * k_weighting_response(freqs, sr)[:, None]
    band = (freqs >= VOCAL_BAND_HZ[0]) & (freqs < VOCAL_BAND_HZ[1])
    share = []
    for frames in _frames_in(bounds, fps, weighted.shape[1]):
        total = weighted[:, frames].sum()
        share.append(float(weighted[band, frames].sum() / total) if total > 0 else 0.0)
    return np.array(share)
