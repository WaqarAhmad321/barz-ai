from collections.abc import Callable, Sequence
from dataclasses import dataclass
from functools import lru_cache

import numpy as np
from numpy.typing import NDArray
from pedalboard import Pedalboard, Plugin
from scipy import signal

Audio = NDArray[np.floating]
"""(channels, samples) or (samples,); float64, or float32 for full-length stereo buses."""

DENORMAL_FLOOR = 1e-30
FILTER_BLOCK_SAMPLES = 1 << 16
ZERO_PHASE_PAD_SAMPLES = 4096
PEDALBOARD_MIN_SAMPLES = 1024
NYQUIST_FRACTION_LIMIT = 0.45
OVERSAMPLE_FACTOR = 4
OVERSAMPLE_FIR_TAPS = 193
OVERSAMPLE_FIR_CUTOFF = 0.23
OVERSAMPLE_FIR_KAISER_BETA = 9.0
OVERSAMPLE_BLOCK_SAMPLES = 1 << 15
OVERSAMPLE_CONTEXT_SAMPLES = 64


def storage_dtype(x: Audio) -> type[np.floating]:
    """Results keep float32 storage for float32 inputs; everything else is float64."""
    return np.float32 if x.dtype == np.float32 else np.float64


def flush_denormals(x: Audio) -> Audio:
    x[np.abs(x) < DENORMAL_FLOOR] = 0.0
    return x


@lru_cache(maxsize=256)
def butter_sos(
    order: int, cutoff_hz: float | tuple[float, float], rate_hz: int, btype: str
) -> Audio:
    sos: Audio = signal.butter(order, cutoff_hz, btype=btype, fs=rate_hz, output="sos")
    return sos


def _flush_state(state: Audio) -> Audio:
    state[np.abs(state) < DENORMAL_FLOOR] = 0.0
    return state


def _filter_forward(sos: Audio, source: Audio, out: Audio, state: Audio) -> Audio:
    """sos over source into out, in float64 blocks with denormals flushed; returns the state."""
    length = source.shape[-1]
    for start in range(0, length, FILTER_BLOCK_SAMPLES):
        stop = min(start + FILTER_BLOCK_SAMPLES, length)
        block, state = signal.sosfilt(sos, source[..., start:stop], axis=-1, zi=state)
        out[..., start:stop] = flush_denormals(block)
        state = _flush_state(state)
    return state


def _filter_backward_in_place(sos: Audio, x: Audio, state: Audio) -> None:
    """sos over x in reversed time, from the end, writing each block back into x."""
    for stop in range(x.shape[-1], 0, -FILTER_BLOCK_SAMPLES):
        start = max(0, stop - FILTER_BLOCK_SAMPLES)
        block, state = signal.sosfilt(sos, x[..., start:stop][..., ::-1], axis=-1, zi=state)
        x[..., start:stop] = flush_denormals(block)[..., ::-1]
        state = _flush_state(state)


def _zero_state(sos: Audio, x: Audio) -> Audio:
    return np.zeros((sos.shape[0], *x.shape[:-1], 2))


def sosfilt_flushed(sos: Audio, x: Audio) -> Audio:
    """Causal SOS filtering along the last axis, computed in float64 blocks."""
    data = np.asarray(x)
    out = np.empty(data.shape, dtype=storage_dtype(data))
    _filter_forward(sos, data, out, _zero_state(sos, data))
    return out


def sosfilt_in_place(sos: Audio, x: Audio) -> Audio:
    """sosfilt_flushed writing back into x, for working arrays nobody else holds."""
    _filter_forward(sos, x, x, _zero_state(sos, x))
    return x


class SosStream:
    """Causal SOS filtering of consecutive blocks, carrying (and flushing) the state."""

    def __init__(self, sos: Audio, channels: int) -> None:
        self._sos = sos
        self._state = np.zeros((sos.shape[0], channels, 2))

    def __call__(self, block: Audio) -> Audio:
        filtered, state = signal.sosfilt(self._sos, block, axis=-1, zi=self._state)
        self._state = _flush_state(state)
        return flush_denormals(filtered)


def zero_phase(sos: Audio, x: Audio) -> Audio:
    """Forward then backward filtering with 4096 zeros of padding at both ends, as one output
    array: the leading pad is silent through a filter at rest and only the trailing pad's
    forward ringing feeds the backward pass, so neither pad is materialised."""
    data = np.asarray(x)
    out = np.empty(data.shape, dtype=storage_dtype(data))
    state = _filter_forward(sos, data, out, _zero_state(sos, data))
    pad = np.zeros((*data.shape[:-1], ZERO_PHASE_PAD_SAMPLES))
    ringing, _ = signal.sosfilt(sos, pad, axis=-1, zi=state)
    _, state = signal.sosfilt(sos, ringing[..., ::-1], axis=-1, zi=_zero_state(sos, data))
    _filter_backward_in_place(sos, out, state)
    return out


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


CROSSOVER_ORDER = 2


def crossover_bands(x: Audio, low_hz: float, high_hz: float, rate_hz: int) -> list[Audio]:
    """Low, mid and high bands split at low_hz and high_hz by Linkwitz-Riley 4th-order
    crossovers. A 2nd-order Butterworth low-pass run forward and backward has the LR4 magnitude
    with zero phase, and its complement x - low is the LR4 high-pass, so the bands add back to
    x exactly."""
    low = zero_phase(butter_sos(CROSSOVER_ORDER, float(low_hz), rate_hz, "lowpass"), x)
    upper = np.subtract(x, low, dtype=low.dtype)
    mid = zero_phase(butter_sos(CROSSOVER_ORDER, float(high_hz), rate_hz, "lowpass"), upper)
    upper -= mid
    return [low, mid, upper]


def run_plugins(x: Audio, rate_hz: int, plugins: Sequence[Plugin]) -> Audio:
    """Runs pedalboard on an explicit (channels, samples) float32 buffer.

    pedalboard guesses the layout from the smaller dimension, so short buffers are zero-padded
    to keep samples the larger axis. A long float32 input is passed as it is and the float32
    output kept; anything else comes back as float64.
    """
    if not plugins:
        return x
    data = np.atleast_2d(x)
    length = data.shape[-1]
    if length >= PEDALBOARD_MIN_SAMPLES and data.dtype == np.float32 and data.flags.c_contiguous:
        buffer = data
    else:
        buffer = np.zeros((data.shape[0], max(length, PEDALBOARD_MIN_SAMPLES)), dtype=np.float32)
        buffer[:, :length] = data
    processed = Pedalboard(list(plugins))(buffer, rate_hz, reset=True)
    del buffer
    out = np.ascontiguousarray(processed[:, :length], dtype=storage_dtype(data))
    del processed
    return out.reshape(x.shape) if x.ndim == 1 and out.shape[0] == 1 else out


@lru_cache(maxsize=1)
def oversample_fir() -> Audio:
    taps: Audio = signal.firwin(
        OVERSAMPLE_FIR_TAPS,
        OVERSAMPLE_FIR_CUTOFF,
        window=("kaiser", OVERSAMPLE_FIR_KAISER_BETA),
    )
    return taps


Nonlinearity = Callable[[NDArray[np.float32]], NDArray[np.float32]]


def oversampled_residual(x: Audio, nonlinearity: Nonlinearity) -> Audio:
    """downsample(f(u) - u) for u = x upsampled 4x: what the nonlinearity adds, band-limited.

    Adding it to x applies f at 4x without passing x itself through the anti-aliasing filters,
    so the top octave stays flat. Computed in float32 blocks with FIR context on both sides; the
    alignment matches scipy's resample_poly.
    """
    data = np.asarray(x)
    taps = oversample_fir().astype(np.float32)
    up_taps = taps * OVERSAMPLE_FACTOR
    delay = (taps.size - 1) // 2
    out = np.empty(data.shape, dtype=storage_dtype(data))
    length = data.shape[-1]
    for start in range(0, length, OVERSAMPLE_BLOCK_SAMPLES):
        stop = min(start + OVERSAMPLE_BLOCK_SAMPLES, length)
        seg_start = max(0, start - OVERSAMPLE_CONTEXT_SAMPLES)
        seg_stop = min(length, stop + OVERSAMPLE_CONTEXT_SAMPLES)
        segment = np.asarray(data[..., seg_start:seg_stop], dtype=np.float32)
        high = OVERSAMPLE_FACTOR * segment.shape[-1]
        up = signal.upfirdn(up_taps, segment, up=OVERSAMPLE_FACTOR, axis=-1)
        up = up[..., delay : delay + high]
        added = nonlinearity(up) - up
        down = signal.upfirdn(taps, added, down=OVERSAMPLE_FACTOR, axis=-1)
        first = delay // OVERSAMPLE_FACTOR + start - seg_start
        out[..., start:stop] = down[..., first : first + stop - start]
    return out


def db_to_gain(db: float) -> float:
    return float(10.0 ** (db / 20.0))


def gain_to_db(gain: float) -> float:
    return float(20.0 * np.log10(gain))
