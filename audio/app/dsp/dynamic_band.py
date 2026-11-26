"""Split-band dynamics: one band of a signal is turned down while a detector exceeds a threshold.

Drives the de-esser and plosive control (relative detector on the signal itself, against the full
band or a reference band), beat ducking
(the beat's presence band keyed by the main vocal) and ducked echoes (the delay return keyed by
the vocal bus). y = x + (g - 1) * band, so g = 1 returns the input exactly.
"""

from dataclasses import dataclass

import numpy as np
from numpy.typing import NDArray

from app.dsp.filters import WIDEBAND, Audio, Band, band_component, storage_dtype
from app.dsp.meters import frame_power, power_db

FRAME_SAMPLES = 64
GAIN_BLOCK_SAMPLES = 1 << 16
MS_PER_SECOND = 1000.0


@dataclass(frozen=True)
class Ballistics:
    attack_ms: float
    release_ms: float


@dataclass(frozen=True)
class DynamicBandSettings:
    band: Band
    detector_band: Band
    detector: Ballistics
    threshold_db: float
    ratio: float
    depth_db: float
    reference: Ballistics | None = None
    reference_band: Band = WIDEBAND
    knee_db: float = 3.0
    lookahead_ms: float = 2.0
    floor_db: float = -80.0


@dataclass(frozen=True)
class DynamicBandResult:
    audio: Audio
    reduction_db: NDArray[np.float64]
    active: NDArray[np.bool_]

    @property
    def mean_reduction_db(self) -> float:
        values = self.reduction_db[self.active]
        return float(values.mean()) if values.size else 0.0

    @property
    def max_reduction_db(self) -> float:
        return float(self.reduction_db.max()) if self.reduction_db.size else 0.0


def _coefficient(time_ms: float, rate_hz: int) -> float:
    frame_ms = FRAME_SAMPLES * MS_PER_SECOND / rate_hz
    return float(np.exp(-frame_ms / max(time_ms, 1e-3)))


def envelope(power: NDArray[np.float64], ballistics: Ballistics, rate_hz: int) -> Audio:
    """One-pole attack/release follower on per-frame power, starting from silence."""
    attack = _coefficient(ballistics.attack_ms, rate_hz)
    release = _coefficient(ballistics.release_ms, rate_hz)
    out = np.empty(power.size)
    level = 0.0
    for index, value in enumerate(power.tolist()):
        coefficient = attack if value > level else release
        level = coefficient * level + (1.0 - coefficient) * value
        if level < 1e-30:
            level = 0.0
        out[index] = level
    return out


def gain_reduction_db(over_db: Audio, ratio: float, knee_db: float, depth_db: float) -> Audio:
    slope = 1.0 - 1.0 / ratio
    half_knee = knee_db / 2.0
    reduction = np.where(over_db >= half_knee, over_db * slope, 0.0)
    if knee_db > 0:
        in_knee = (over_db > -half_knee) & (over_db < half_knee)
        knee_curve = slope * (over_db + half_knee) ** 2 / (2.0 * knee_db)
        reduction = np.where(in_knee, knee_curve, reduction)
    return np.minimum(np.maximum(reduction, 0.0), depth_db)


def detector_level_db(
    key: Audio,
    settings: DynamicBandSettings,
    rate_hz: int,
    detected: Audio | None = None,
) -> tuple[Audio, NDArray[np.bool_]]:
    """Detector level per frame; `detected` is the key's detector band when already filtered."""
    if detected is None:
        detected = band_component(key, settings.detector_band, rate_hz)
    detector_power = frame_power(detected, FRAME_SAMPLES)
    del detected
    detector_db = power_db(envelope(detector_power, settings.detector, rate_hz))
    if settings.reference is None:
        return detector_db, detector_db > settings.floor_db
    reference = band_component(key, settings.reference_band, rate_hz)
    reference_power = envelope(frame_power(reference, FRAME_SAMPLES), settings.reference, rate_hz)
    reference_db = power_db(reference_power)
    return detector_db - reference_db, reference_db > settings.floor_db


def dynamic_band(
    x: Audio,
    rate_hz: int,
    settings: DynamicBandSettings,
    key: Audio | None = None,
    out: Audio | None = None,
) -> DynamicBandResult:
    """x is (channels, samples); key is a mono sidechain of the same length (default: x's mix).
    `out` receives the result when given (it may be x itself, for a working buffer).

    Frames start at sample 0 of x, so callers pass windows that begin on the render grid.
    """
    data = np.atleast_2d(x)
    sidechain = data if key is None else key
    band = None
    shares_band = settings.detector_band == settings.band and not settings.band.wideband
    if key is None and shares_band and settings.reference_band.wideband:
        band = band_component(data, settings.band, rate_hz)
    level_db, active = detector_level_db(sidechain, settings, rate_hz, band)
    reduction = gain_reduction_db(
        level_db - settings.threshold_db, settings.ratio, settings.knee_db, settings.depth_db
    )
    reduction[~active] = 0.0
    if settings.depth_db <= 0 or not np.any(reduction > 0):
        return DynamicBandResult(x, np.zeros_like(reduction), active)
    if band is None:
        band = data if settings.band == WIDEBAND else band_component(data, settings.band, rate_hz)
    lookahead = settings.lookahead_ms * rate_hz / MS_PER_SECOND
    centres = np.arange(reduction.size) * FRAME_SAMPLES + (FRAME_SAMPLES - 1) / 2.0
    if out is None:
        out = np.empty(data.shape, dtype=storage_dtype(data)) if band is data else band
    out = np.atleast_2d(out)
    for start in range(0, data.shape[-1], GAIN_BLOCK_SAMPLES):
        stop = min(start + GAIN_BLOCK_SAMPLES, data.shape[-1])
        positions = np.arange(start, stop) + lookahead
        gain = 10.0 ** (-np.interp(positions, centres, reduction) / 20.0)
        out[:, start:stop] = data[:, start:stop] + (gain - 1.0) * band[:, start:stop]
    return DynamicBandResult(out.reshape(x.shape), reduction, active)


def linked_key(x: Audio) -> Audio:
    """max(|L|, |R|) per sample, so a compressor keyed on it moves every channel together."""
    data = np.atleast_2d(x)
    key = np.empty(data.shape[-1], dtype=storage_dtype(data))
    for start in range(0, data.shape[-1], GAIN_BLOCK_SAMPLES):
        stop = min(start + GAIN_BLOCK_SAMPLES, data.shape[-1])
        np.max(np.abs(data[:, start:stop]), axis=0, out=key[start:stop])
    return key


def compressor_settings(
    threshold_db: float, ratio: float, attack_ms: float, release_ms: float, max_reduction_db: float
) -> DynamicBandSettings:
    """A wideband compressor on the key's RMS, with the helper's 3 dB knee and 2 ms lookahead."""
    return DynamicBandSettings(
        band=WIDEBAND,
        detector_band=WIDEBAND,
        detector=Ballistics(attack_ms=attack_ms, release_ms=release_ms),
        threshold_db=threshold_db,
        ratio=ratio,
        depth_db=max_reduction_db,
    )


def linked_compress(
    x: Audio, rate_hz: int, settings: DynamicBandSettings, out: Audio | None = None
) -> DynamicBandResult:
    return dynamic_band(x, rate_hz, settings, key=linked_key(x), out=out)
