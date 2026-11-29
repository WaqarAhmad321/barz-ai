"""Noise reduction with a profile taken from the take's own quiet frames.

noisereduce runs on fixed chunks of the take's absolute timeline (2^19 samples with 2^15 of
context each side), so a range render computes exactly the chunks the full render computes.
"""

from dataclasses import dataclass

import noisereduce
import numpy as np
from numpy.typing import NDArray

from app.dsp.filters import Audio
from app.dsp.meters import frame_power, power_db

PROFILE_FRAME_SAMPLES = 2048
PROFILE_PERCENTILE = 10
PROFILE_BAND_DB = 6.0
PROFILE_UNDER_ACTIVE_DB = 20.0
ACTIVE_PERCENTILE = 95
ACTIVE_RANGE_DB = 15.0
MIN_QUIET_S = 0.5
MAX_PROFILE_S = 10.0
CHUNK_SAMPLES = 1 << 19
CONTEXT_SAMPLES = 1 << 15
N_FFT = 2048
MAX_PROP_DECREASE = 0.9
FALLBACK_SCALE = 0.7


@dataclass(frozen=True)
class NoiseProfile:
    frames: NDArray[np.int64]
    rate_hz: int

    @property
    def quiet_s(self) -> float:
        return self.frames.size * PROFILE_FRAME_SAMPLES / self.rate_hz

    @property
    def stationary(self) -> bool:
        return self.quiet_s >= MIN_QUIET_S


def find_quiet_frames(x: Audio, rate_hz: int) -> NoiseProfile:
    """Frames within 6 dB of the 10th percentile and 20 dB under the active level, up to 10 s."""
    power = frame_power(x, PROFILE_FRAME_SAMPLES)
    if power.size == 0 or not np.any(power > 0):
        return NoiseProfile(np.zeros(0, dtype=np.int64), rate_hz)
    levels = power_db(power)
    nonzero = power > 0
    top = float(np.percentile(levels[nonzero], ACTIVE_PERCENTILE))
    active = nonzero & (levels >= top - ACTIVE_RANGE_DB)
    active_level = float(power_db(float(power[active].mean())))
    floor = float(np.percentile(levels[nonzero], PROFILE_PERCENTILE))
    quiet = (
        nonzero
        & (np.abs(levels - floor) <= PROFILE_BAND_DB)
        & (levels <= active_level - PROFILE_UNDER_ACTIVE_DB)
    )
    limit = int(MAX_PROFILE_S * rate_hz) // PROFILE_FRAME_SAMPLES
    return NoiseProfile(np.flatnonzero(quiet)[:limit].astype(np.int64), rate_hz)


def profile_samples(x: Audio, profile: NoiseProfile) -> Audio:
    if profile.frames.size == 0:
        return np.zeros(0)
    starts = profile.frames * PROFILE_FRAME_SAMPLES
    offsets = np.arange(PROFILE_FRAME_SAMPLES)
    indices = (starts[:, None] + offsets[None, :]).ravel()
    return np.asarray(x[indices[indices < x.shape[-1]]], dtype=np.float64)


def _chunk_input(x: Audio, chunk: int) -> Audio:
    start = chunk * CHUNK_SAMPLES - CONTEXT_SAMPLES
    stop = (chunk + 1) * CHUNK_SAMPLES + CONTEXT_SAMPLES
    out = np.zeros(stop - start)
    source_start = max(start, 0)
    source_stop = min(stop, x.shape[-1])
    if source_stop > source_start:
        out[source_start - start : source_stop - start] = x[source_start:source_stop]
    return out


def _reduce(segment: Audio, rate_hz: int, noise: Audio, amount: float, stationary: bool) -> Audio:
    if stationary:
        reduced = noisereduce.reduce_noise(
            y=segment,
            sr=rate_hz,
            stationary=True,
            y_noise=noise,
            prop_decrease=amount,
            n_fft=N_FFT,
            padding=0,
            chunk_size=segment.size,
        )
    else:
        reduced = noisereduce.reduce_noise(
            y=segment,
            sr=rate_hz,
            stationary=False,
            prop_decrease=amount * FALLBACK_SCALE,
            n_fft=N_FFT,
            padding=0,
            chunk_size=segment.size,
        )
    return np.asarray(reduced, dtype=np.float64)


def denoise_window(
    x: Audio,
    rate_hz: int,
    amount: float,
    profile: NoiseProfile,
    window_start: int,
    window_end: int,
) -> Audio:
    """Denoised samples [window_start, window_end) of the full-length mono signal x."""
    strength = min(max(amount, 0.0), MAX_PROP_DECREASE)
    noise = profile_samples(x, profile)
    first = window_start // CHUNK_SAMPLES
    last = (max(window_end, window_start + 1) - 1) // CHUNK_SAMPLES
    out = np.zeros(window_end - window_start)
    for chunk in range(first, last + 1):
        reduced = _reduce(_chunk_input(x, chunk), rate_hz, noise, strength, profile.stationary)
        core = reduced[CONTEXT_SAMPLES : CONTEXT_SAMPLES + CHUNK_SAMPLES]
        chunk_start = chunk * CHUNK_SAMPLES
        lo = max(chunk_start, window_start)
        hi = min(chunk_start + CHUNK_SAMPLES, window_end)
        out[lo - window_start : hi - window_start] = core[lo - chunk_start : hi - chunk_start]
    return out


def frames_level_db(x: Audio, frames: NDArray[np.int64], offset: int) -> float | None:
    """RMS level, as dBFS, of the given profile frames that fall inside x (x starts at offset)."""
    starts = frames * PROFILE_FRAME_SAMPLES - offset
    inside = starts[(starts >= 0) & (starts + PROFILE_FRAME_SAMPLES <= x.shape[-1])]
    if inside.size == 0:
        return None
    indices = (inside[:, None] + np.arange(PROFILE_FRAME_SAMPLES)[None, :]).ravel()
    power = float(np.mean(x[indices] ** 2))
    return round(float(power_db(power)), 3) if power > 0 else None
