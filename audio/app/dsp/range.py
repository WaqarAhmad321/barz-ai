from dataclasses import dataclass

import numpy as np

from app.dsp.filters import Audio
from app.dsp.timeline import SESSION_RATE_HZ, seconds_to_samples

GRID_SAMPLES = 4096
MIN_PREROLL_S = 3.0
MAX_PREROLL_S = 10.0
POSTROLL_S = 1.0
PREROLL_DECAY_DB = 80.0
FREEVERB_LONGEST_COMB_S = 1617 / 44100
FREEVERB_ROOM_SCALE = 0.28
FREEVERB_ROOM_OFFSET = 0.7


@dataclass(frozen=True)
class RenderWindow:
    """The exact output range [start, end) and the processed window around it, in samples."""

    start: int
    end: int
    window_start: int
    window_end: int

    @property
    def length(self) -> int:
        return self.end - self.start

    @property
    def window_length(self) -> int:
        return self.window_end - self.window_start

    @property
    def is_full(self) -> bool:
        return self.window_start == self.start and self.window_end == self.end

    def trim(self, x: Audio) -> Audio:
        offset = self.start - self.window_start
        return np.ascontiguousarray(x[..., offset : offset + self.length])

    def cut(self, x: Audio) -> Audio:
        """The window's samples from a timeline-length signal, zero-padded past its end."""
        out = np.zeros((*x.shape[:-1], self.window_length))
        available = max(0, min(self.window_end, x.shape[-1]) - self.window_start)
        out[..., :available] = x[..., self.window_start : self.window_start + available]
        return out


def full_window(length: int) -> RenderWindow:
    return RenderWindow(0, length, 0, length)


def range_window(
    start: int,
    end: int,
    length: int,
    preroll_s: float,
    rate_hz: int = SESSION_RATE_HZ,
) -> RenderWindow:
    """Pre-roll covers effect decay; the window start sits on the 4096-sample grid."""
    preroll = seconds_to_samples(min(max(preroll_s, MIN_PREROLL_S), MAX_PREROLL_S), rate_hz)
    window_start = max(0, ((start - preroll) // GRID_SAMPLES) * GRID_SAMPLES)
    window_end = min(length, end + seconds_to_samples(POSTROLL_S, rate_hz))
    return RenderWindow(start, end, window_start, window_end)


def echo_decay_s(time_s: float, feedback: float) -> float:
    if feedback <= 0:
        return time_s
    loss_db_per_echo = -20.0 * np.log10(feedback)
    return float(time_s * (1.0 + PREROLL_DECAY_DB / loss_db_per_echo))


def reverb_decay_s(room_size: float, predelay_s: float) -> float:
    comb_gain = room_size * FREEVERB_ROOM_SCALE + FREEVERB_ROOM_OFFSET
    loss_db_per_pass = -20.0 * np.log10(comb_gain)
    return float(predelay_s + FREEVERB_LONGEST_COMB_S * PREROLL_DECAY_DB / loss_db_per_pass)


def effect_preroll_s(echo_s: float | None, reverb_s: float | None) -> float:
    candidates = [MIN_PREROLL_S, *(s for s in (echo_s, reverb_s) if s is not None)]
    return min(max(candidates), MAX_PREROLL_S)
