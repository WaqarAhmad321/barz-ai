from collections.abc import Sequence
from dataclasses import dataclass
from functools import lru_cache

import numpy as np
from numpy.typing import NDArray
from pedalboard import Pedalboard, Plugin
from scipy import signal

Audio = NDArray[np.float64]

DENORMAL_FLOOR = 1e-30
FILTER_BLOCK_SAMPLES = 1 << 16
ZERO_PHASE_PAD_SAMPLES = 4096
PEDALBOARD_MIN_SAMPLES = 1024
NYQUIST_FRACTION_LIMIT = 0.45
OVERSAMPLE_FACTOR = 4
OVERSAMPLE_FIR_TAPS = 193
OVERSAMPLE_FIR_CUTOFF = 0.23
OVERSAMPLE_FIR_KAISER_BETA = 9.0


def flush_denormals(x: Audio) -> Audio:
    x[np.abs(x) < DENORMAL_FLOOR] = 0.0
    return x


@lru_cache(maxsize=256)
def butter_sos(
    order: int, cutoff_hz: float | tuple[float, float], rate_hz: int, btype: str
) -> Audio:
    sos: Audio = signal.butter(order, cutoff_hz, btype=btype, fs=rate_hz, output="sos")
    return sos


def sosfilt_flushed(sos: Audio, x: Audio) -> Audio:
    """Causal SOS filtering along the last axis, in blocks that flush denormal state."""
    data = np.asarray(x, dtype=np.float64)
    out = np.empty_like(data)
    state = np.zeros((sos.shape[0], *data.shape[:-1], 2))
    length = data.shape[-1]
    for start in range(0, length, FILTER_BLOCK_SAMPLES):
        stop = min(start + FILTER_BLOCK_SAMPLES, length)
        block, state = signal.sosfilt(sos, data[..., start:stop], axis=-1, zi=state)
        state[np.abs(state) < DENORMAL_FLOOR] = 0.0
        out[..., start:stop] = flush_denormals(block)
    return out


def zero_phase(sos: Audio, x: Audio) -> Audio:
    pad = [(0, 0)] * (x.ndim - 1) + [(ZERO_PHASE_PAD_SAMPLES, ZERO_PHASE_PAD_SAMPLES)]
    padded = np.pad(x, pad)
    forward = sosfilt_flushed(sos, padded)
    backward = sosfilt_flushed(sos, forward[..., ::-1])[..., ::-1]
    return np.ascontiguousarray(backward[..., ZERO_PHASE_PAD_SAMPLES:-ZERO_PHASE_PAD_SAMPLES])


def highpass(x: Audio, cutoff_hz: float, rate_hz: int, order: int = 4) -> Audio:
    return sosfilt_flushed(butter_sos(order, float(cutoff_hz), rate_hz, "highpass"), x)


def lowpass(x: Audio, cutoff_hz: float, rate_hz: int, order: int = 2) -> Audio:
    if cutoff_hz >= NYQUIST_FRACTION_LIMIT * rate_hz:
        return x
    return sosfilt_flushed(butter_sos(order, float(cutoff_hz), rate_hz, "lowpass"), x)


@dataclass(frozen=True)
class Band:
    """A frequency region; None on an edge leaves that side open, both None is wideband."""

    low_hz: float | None = None
    high_hz: float | None = None

    @property
    def wideband(self) -> bool:
        return self.low_hz is None and self.high_hz is None


WIDEBAND = Band()
BAND_FILTER_ORDER = 4


def band_component(x: Audio, band: Band, rate_hz: int) -> Audio:
    """The part of x inside the band, zero-phase so it stays aligned with x."""
    if band.wideband:
        return x
    high = band.high_hz
    if high is not None and high >= NYQUIST_FRACTION_LIMIT * rate_hz:
        high = None
    if band.low_hz is not None and high is not None:
        sos = butter_sos(BAND_FILTER_ORDER, (band.low_hz, high), rate_hz, "bandpass")
    elif band.low_hz is not None:
        sos = butter_sos(BAND_FILTER_ORDER, band.low_hz, rate_hz, "highpass")
    elif high is not None:
        sos = butter_sos(BAND_FILTER_ORDER, high, rate_hz, "lowpass")
    else:
        return x
    return zero_phase(sos, x)


def run_plugins(x: Audio, rate_hz: int, plugins: Sequence[Plugin]) -> Audio:
    """Runs pedalboard on an explicit (channels, samples) float32 buffer.

    pedalboard guesses the layout from the smaller dimension, so short buffers are zero-padded
    to keep samples the larger axis.
    """
    if not plugins:
        return x
    data = np.atleast_2d(x)
    length = data.shape[-1]
    padded_length = max(length, PEDALBOARD_MIN_SAMPLES)
    buffer = np.zeros((data.shape[0], padded_length), dtype=np.float32)
    buffer[:, :length] = data
    processed = Pedalboard(list(plugins))(buffer, rate_hz, reset=True)
    out = np.asarray(processed[:, :length], dtype=np.float64)
    return out.reshape(x.shape) if x.ndim == 1 and out.shape[0] == 1 else out


@lru_cache(maxsize=1)
def oversample_fir() -> Audio:
    taps: Audio = signal.firwin(
        OVERSAMPLE_FIR_TAPS,
        OVERSAMPLE_FIR_CUTOFF,
        window=("kaiser", OVERSAMPLE_FIR_KAISER_BETA),
    )
    return taps


def upsample(x: Audio) -> NDArray[np.float32]:
    """4x up in float32: the oversampled path feeds float32-precision stages anyway."""
    taps = oversample_fir().astype(np.float32)
    up: NDArray[np.float32] = signal.resample_poly(
        np.asarray(x, dtype=np.float32), OVERSAMPLE_FACTOR, 1, axis=-1, window=taps
    )
    return up


def downsample(x: NDArray[np.floating]) -> Audio:
    taps = oversample_fir().astype(np.float32)
    down = signal.resample_poly(
        np.asarray(x, dtype=np.float32), 1, OVERSAMPLE_FACTOR, axis=-1, window=taps
    )
    return np.asarray(down, dtype=np.float64)


def db_to_gain(db: float) -> float:
    return float(10.0 ** (db / 20.0))


def gain_to_db(gain: float) -> float:
    return float(20.0 * np.log10(gain))
