"""Doubler: two modulated-delay voices, LFO phase from the absolute sample index."""

from dataclasses import dataclass

import numpy as np
from scipy import signal

from app.dsp.filters import (
    DENORMAL_FLOOR,
    Audio,
    butter_sos,
    flush_denormals,
)

VOICE_HIGHPASS_HZ = 150.0
VOICE_HIGHPASS_ORDER = 2
VOICE_GAIN_AT_FULL = 0.7
MS_PER_SECOND = 1000.0
BLOCK_SAMPLES = 1 << 16
HERMITE_BEFORE = 1
HERMITE_AFTER = 2


@dataclass(frozen=True)
class Voice:
    delay_ms: float
    depth_ms: float
    rate_hz: float


LEFT_VOICE = Voice(11.0, 1.2, 0.31)
RIGHT_VOICE = Voice(17.0, 1.5, 0.43)


def _hermite_read(x: Audio, positions: Audio) -> Audio:
    """4-point cubic Hermite read of x at fractional positions; outside x reads as silence.

    Only the stretch of x the positions touch is copied, so a block read stays block-sized.
    """
    base = np.floor(positions).astype(np.int64)
    frac = positions - base
    lo = int(base.min()) - HERMITE_BEFORE
    hi = int(base.max()) + HERMITE_AFTER + 1
    local = np.zeros(hi - lo)
    src_lo, src_hi = max(lo, 0), min(hi, x.size)
    if src_hi > src_lo:
        local[src_lo - lo : src_hi - lo] = x[src_lo:src_hi]
    index = base - lo
    xm1 = local[index - 1]
    x0 = local[index]
    x1 = local[index + 1]
    x2 = local[index + 2]
    c1 = 0.5 * (x1 - xm1)
    c2 = xm1 - 2.5 * x0 + 2.0 * x1 - 0.5 * x2
    c3 = 0.5 * (x2 - xm1) + 1.5 * (x0 - x1)
    out = ((c3 * frac + c2) * frac + c1) * frac + x0
    valid = (base >= -1) & (base < x.size + 1)
    return np.where(valid, out, 0.0)


def _voice_block(
    x: Audio, rate_hz: int, spec: Voice, start_sample: int, start: int, stop: int
) -> Audio:
    index = np.arange(start, stop, dtype=np.float64)
    phase = 2.0 * np.pi * spec.rate_hz * (start_sample + index) / rate_hz
    delay = (spec.delay_ms + spec.depth_ms * np.sin(phase)) * rate_hz / MS_PER_SECOND
    return _hermite_read(x, index - delay)


def double(x: Audio, rate_hz: int, amount: float, start_sample: int) -> Audio:
    """Mono in, stereo out; scaled so the mono sum keeps the input's power.

    Each voice is built and high-passed block by block in float64 and stored as float32: the
    doubler is the last stage before the float32 safety limiter.
    """
    data = np.atleast_2d(x)
    mono = np.asarray(data[0] if data.shape[0] == 1 else data.mean(axis=0), dtype=np.float64)
    out = np.empty((2, mono.size), dtype=np.float32)
    voice_gain = amount * VOICE_GAIN_AT_FULL
    if voice_gain <= 0:
        out[:] = mono
        return out
    norm = 1.0 / np.sqrt(1.0 + voice_gain * voice_gain / 2.0)
    sos = butter_sos(VOICE_HIGHPASS_ORDER, VOICE_HIGHPASS_HZ, rate_hz, "highpass")
    states = [np.zeros((sos.shape[0], 2)) for _ in (LEFT_VOICE, RIGHT_VOICE)]
    for start in range(0, mono.size, BLOCK_SAMPLES):
        stop = min(start + BLOCK_SAMPLES, mono.size)
        for row, spec in enumerate((LEFT_VOICE, RIGHT_VOICE)):
            delayed = _voice_block(mono, rate_hz, spec, start_sample, start, stop)
            voiced, state = signal.sosfilt(sos, delayed, zi=states[row])
            state[np.abs(state) < DENORMAL_FLOOR] = 0.0
            states[row] = state
            out[row, start:stop] = norm * (mono[start:stop] + voice_gain * flush_denormals(voiced))
    return out
