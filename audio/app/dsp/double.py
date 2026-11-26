"""Doubler: two modulated-delay voices, LFO phase from the absolute sample index."""

from dataclasses import dataclass

import numpy as np

from app.dsp.filters import Audio, highpass

VOICE_HIGHPASS_HZ = 150.0
VOICE_HIGHPASS_ORDER = 2
VOICE_GAIN_AT_FULL = 0.7
MS_PER_SECOND = 1000.0


@dataclass(frozen=True)
class Voice:
    delay_ms: float
    depth_ms: float
    rate_hz: float


LEFT_VOICE = Voice(11.0, 1.2, 0.31)
RIGHT_VOICE = Voice(17.0, 1.5, 0.43)


def _hermite_read(x: Audio, positions: Audio) -> Audio:
    """4-point cubic Hermite read of x at fractional positions; outside x reads as silence."""
    padded = np.concatenate([np.zeros(2), x, np.zeros(3)])
    base = np.floor(positions).astype(np.int64)
    frac = positions - base
    index = base + 2
    valid = (base >= -1) & (base < x.size + 1)
    index = np.clip(index, 1, padded.size - 3)
    xm1 = padded[index - 1]
    x0 = padded[index]
    x1 = padded[index + 1]
    x2 = padded[index + 2]
    c1 = 0.5 * (x1 - xm1)
    c2 = xm1 - 2.5 * x0 + 2.0 * x1 - 0.5 * x2
    c3 = 0.5 * (x2 - xm1) + 1.5 * (x0 - x1)
    out = ((c3 * frac + c2) * frac + c1) * frac + x0
    return np.where(valid, out, 0.0)


def voice(x: Audio, rate_hz: int, spec: Voice, start_sample: int) -> Audio:
    absolute = start_sample + np.arange(x.size, dtype=np.float64)
    phase = 2.0 * np.pi * spec.rate_hz * absolute / rate_hz
    delay = (spec.delay_ms + spec.depth_ms * np.sin(phase)) * rate_hz / MS_PER_SECOND
    delayed = _hermite_read(x, np.arange(x.size, dtype=np.float64) - delay)
    return highpass(delayed, VOICE_HIGHPASS_HZ, rate_hz, VOICE_HIGHPASS_ORDER)


def double(x: Audio, rate_hz: int, amount: float, start_sample: int) -> Audio:
    """Mono in, stereo out; scaled so the mono sum keeps the input's power."""
    mono = np.atleast_2d(x).mean(axis=0)
    voice_gain = amount * VOICE_GAIN_AT_FULL
    if voice_gain <= 0:
        return np.vstack([mono, mono])
    norm = 1.0 / np.sqrt(1.0 + voice_gain * voice_gain / 2.0)
    left = voice(mono, rate_hz, LEFT_VOICE, start_sample)
    right = voice(mono, rate_hz, RIGHT_VOICE, start_sample)
    return np.vstack([norm * (mono + voice_gain * left), norm * (mono + voice_gain * right)])
