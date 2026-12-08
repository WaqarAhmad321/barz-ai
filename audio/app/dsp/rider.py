"""Vocal rider: slow gain riding toward the take's active level, holding through the gaps."""

from dataclasses import dataclass

import numpy as np

from app.dsp.filters import Audio
from app.dsp.meters import active_level_db, frame_power, power_db

FRAME_SAMPLES = 512
LEVEL_BLOCK_SAMPLES = 19_200
ACTIVITY_BELOW_TARGET_DB = 20.0
GAIN_BLOCK_SAMPLES = 1 << 16
MS_PER_SECOND = 1000.0


@dataclass(frozen=True)
class RideResult:
    audio: Audio
    gain_db: np.ndarray

    @property
    def max_boost_db(self) -> float:
        return float(max(self.gain_db.max(initial=0.0), 0.0))

    @property
    def max_cut_db(self) -> float:
        return float(max(-self.gain_db.min(initial=0.0), 0.0))


def take_active_level_db(take: Audio) -> float | None:
    """The take's level while it sounds: mean power of the 400 ms blocks within 15 dB of its
    95th-percentile block; None for a silent take."""
    return active_level_db(frame_power(take, LEVEL_BLOCK_SAMPLES))


def ride_gain_db(
    level_db: np.ndarray, target_db: float, range_db: float, speed_ms: float, rate_hz: int
) -> np.ndarray:
    """Per-frame gain toward target_db, within ±range_db. The level is a power average over
    about speed_ms of active frames only; a frame more than 20 dB under the target is a gap,
    where the level and the gain hold, so noise between phrases is never ridden up."""
    frame_ms = FRAME_SAMPLES * MS_PER_SECOND / rate_hz
    coefficient = float(np.exp(-frame_ms / speed_ms))
    threshold_db = target_db - ACTIVITY_BELOW_TARGET_DB
    gains = np.zeros(level_db.size)
    smoothed: float | None = None
    gain = 0.0
    for index, level in enumerate(level_db.tolist()):
        if level >= threshold_db:
            power = 10.0 ** (level / 10.0)
            smoothed = (
                power if smoothed is None else coefficient * smoothed + (1 - coefficient) * power
            )
            gain = float(np.clip(target_db - float(power_db(smoothed)), -range_db, range_db))
        gains[index] = gain
    return gains


def ride(x: Audio, rate_hz: int, target_db: float, range_db: float, speed_ms: float) -> RideResult:
    """x times the riding gain, interpolated between frame centres. Frames start at sample 0 of
    x, so callers pass windows that begin on the render grid."""
    gains = ride_gain_db(
        power_db(frame_power(x, FRAME_SAMPLES)), target_db, range_db, speed_ms, rate_hz
    )
    centres = np.arange(gains.size) * FRAME_SAMPLES + (FRAME_SAMPLES - 1) / 2.0
    out = np.empty(np.shape(x))
    length = np.shape(x)[-1]
    for start in range(0, length, GAIN_BLOCK_SAMPLES):
        stop = min(start + GAIN_BLOCK_SAMPLES, length)
        gain = 10.0 ** (np.interp(np.arange(start, stop), centres, gains) / 20.0)
        out[..., start:stop] = x[..., start:stop] * gain
    return RideResult(out, gains)
