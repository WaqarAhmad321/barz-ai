"""Recording quality measurements on the 48 kHz processing copy (spec rule 14 thresholds)."""

from dataclasses import dataclass

import numpy as np
from scipy import signal

from app.analysis import spectral
from app.analysis.measure import (
    DIGITAL_SILENCE_DBFS,
    amp_to_db,
    clip_runs,
    frame_rms,
    power_to_db,
)
from app.analysis.models import Status
from app.analysis.take.frames import FRAME_S, FrameFeatures, Region
from app.core import loudness

RATE = 48_000
NOISE_FRAME_S = 0.05
NOISE_PERCENTILE = 10
MIN_NON_VOCAL_S = 2.0
HUM_FAMILIES = (50.0, 60.0)
HUM_HARMONICS = 3
HUM_SEARCH_HZ = 1.5
HUM_NEIGHBOUR_HZ = (4.0, 12.0)
HUM_MIN_PROMINENCE_DB = 6.0
MIN_SILENCE_FOR_HUM_S = 1.0
PLOSIVE_CUTOFF_HZ = 120.0
PLOSIVE_FRAME_S = 0.01
PLOSIVE_ABOVE_MEDIAN_DB = 15.0
PLOSIVE_MIN_RATIO_DB = -6.0
PLOSIVE_MAX_S = 0.08
PLOSIVE_ONSET_WINDOW_S = 0.08
SIBILANCE_BAND_HZ = (5000.0, 10000.0)
SIBILANCE_FRAME_S = 0.01
SIBILANCE_ABOVE_MEDIAN_DB = 12.0
SIBILANCE_MIN_RATIO_DB = -10.0
SIBILANCE_DURATION_S = (0.02, 0.25)
SIBILANCE_PEAK_SEARCH_HZ = (3500.0, 12000.0)
SIBILANCE_WELCH_SEGMENT = 1024
BANDWIDTH_EDGE_DB = 50.0
WELCH_SEGMENT = 4096
ROOM_MIN_GAP_S = 0.3
ROOM_FIT_S = (0.02, 0.2)
ROOM_ABOVE_FLOOR_DB = 5.0
THIRD_OCTAVE_CENTRES_HZ = tuple(1000.0 * 2 ** (k / 3) for k in range(-17, 14))
REFERENCE_BAND_INDEX = 17
LEVEL_WINDOW_S = 3.0
LEVEL_HOP_S = 1.0
LEVEL_SPAN_LU = 4.0
EVENT_MERGE_S = 0.05
MAX_EVENTS = 200
MS = 1000.0


@dataclass(frozen=True)
class Event:
    time_s: float
    duration_s: float
    value_db: float


@dataclass(frozen=True)
class EventList:
    events: list[Event]
    count: int


NO_EVENTS = EventList([], 0)


def bounded_events(starts_s: np.ndarray, durations_s: np.ndarray, values: np.ndarray) -> EventList:
    """Merges time-ordered events less than 50 ms apart, then keeps the MAX_EVENTS strongest
    (highest value, then longest) in time order; `count` is every merged event."""
    if starts_s.size == 0:
        return NO_EVENTS
    ends = starts_s + durations_s
    reach = np.maximum.accumulate(ends)
    firsts = np.flatnonzero(np.r_[True, starts_s[1:] - reach[:-1] > EVENT_MERGE_S])
    merged_starts = starts_s[firsts]
    merged_durations = np.maximum.reduceat(ends, firsts) - merged_starts
    merged_values = np.maximum.reduceat(values, firsts)
    strongest = np.lexsort((-merged_durations, -merged_values))[:MAX_EVENTS]
    events = [
        Event(float(merged_starts[i]), float(merged_durations[i]), float(merged_values[i]))
        for i in np.sort(strongest)
    ]
    return EventList(events, int(firsts.size))


def _event_list(events: list[Event]) -> EventList:
    return bounded_events(
        np.array([e.time_s for e in events]),
        np.array([e.duration_s for e in events]),
        np.array([e.value_db for e in events]),
    )


def status(value: float | None, check: float, problem: float, *, higher_is_worse: bool) -> Status:
    if value is None:
        return "ok"
    if higher_is_worse:
        return "problem" if value > problem else "check" if value > check else "ok"
    return "problem" if value < problem else "check" if value < check else "ok"


def active_mask_at(frames: FrameFeatures, times_s: np.ndarray) -> np.ndarray:
    index = np.clip((times_s / FRAME_S).astype(int), 0, frames.active.size - 1)
    return frames.active[index]


def noise_floor_dbfs(x: np.ndarray, frames: FrameFeatures) -> tuple[float | None, float]:
    size = int(NOISE_FRAME_S * RATE)
    levels = amp_to_db(frame_rms(x, size))
    centres = (np.arange(levels.size) + 0.5) * NOISE_FRAME_S
    outside = levels[~active_mask_at(frames, centres)]
    audible = outside[outside > DIGITAL_SILENCE_DBFS]
    # Digital silence is not the room's noise; it is the floor only when nothing else is there.
    if audible.size * NOISE_FRAME_S >= MIN_NON_VOCAL_S:
        outside = audible
    non_vocal_s = outside.size * NOISE_FRAME_S
    if non_vocal_s < MIN_NON_VOCAL_S:
        return None, non_vocal_s
    return float(np.percentile(outside, NOISE_PERCENTILE)), non_vocal_s


def active_level_dbfs(x: np.ndarray, frames: FrameFeatures) -> float | None:
    hop = int(FRAME_S * RATE)
    usable = min(frames.active.size * hop, x.size)
    mask = np.repeat(frames.active, hop)[:usable]
    if not mask.any():
        return None
    return float(amp_to_db(np.sqrt(np.mean(x[:usable][mask].astype(np.float64) ** 2))))


def _silence_samples(x: np.ndarray, frames: FrameFeatures) -> np.ndarray:
    hop = int(FRAME_S * RATE)
    usable = min(frames.active.size * hop, x.size)
    mask = ~np.repeat(frames.active, hop)[:usable]
    return x[:usable][mask]


def hum(x: np.ndarray, frames: FrameFeatures) -> tuple[float | None, float | None, float]:
    """(family Hz or None, hum level dBFS, prominence dB) from narrow peaks in silences."""
    quiet = _silence_samples(x, frames)
    if quiet.size < MIN_SILENCE_FOR_HUM_S * RATE:
        quiet = x
    freqs, psd = signal.welch(quiet, RATE, nperseg=min(quiet.size, RATE), scaling="spectrum")
    best: tuple[float | None, float | None, float] = (None, None, 0.0)
    for family in HUM_FAMILIES:
        prominences, powers = [], []
        for harmonic in range(1, HUM_HARMONICS + 1):
            f = family * harmonic
            peak_bins = np.abs(freqs - f) <= HUM_SEARCH_HZ
            near = (np.abs(freqs - f) >= HUM_NEIGHBOUR_HZ[0]) & (
                np.abs(freqs - f) <= HUM_NEIGHBOUR_HZ[1]
            )
            peak = float(psd[peak_bins].max())
            prominences.append(float(power_to_db(peak) - power_to_db(np.median(psd[near]))))
            powers.append(peak)
        prominence = max(prominences)
        if prominence > best[2]:
            level = float(power_to_db(sum(powers)))
            best = (family, level, prominence)
    if best[2] < HUM_MIN_PROMINENCE_DB:
        return None, best[1], best[2]
    return best


def _band_level_db(
    x: np.ndarray, band: tuple[float, float] | float, frame_s: float, btype: str
) -> np.ndarray:
    sos = signal.butter(4, band, btype=btype, fs=RATE, output="sos")
    filtered = signal.sosfilt(sos, x)
    return amp_to_db(frame_rms(filtered, int(frame_s * RATE)))


def _runs(mask: np.ndarray) -> list[tuple[int, int]]:
    edges = np.flatnonzero(np.diff(np.concatenate([[0], mask.astype(np.int8), [0]])))
    return list(zip(edges[::2].tolist(), edges[1::2].tolist(), strict=True))


def plosives(x: np.ndarray, frames: FrameFeatures, onsets_s: np.ndarray) -> EventList:
    low = _band_level_db(x, PLOSIVE_CUTOFF_HZ, PLOSIVE_FRAME_S, "lowpass")
    full = amp_to_db(frame_rms(x, int(PLOSIVE_FRAME_S * RATE)))
    centres = (np.arange(low.size) + 0.5) * PLOSIVE_FRAME_S
    active = active_mask_at(frames, centres)
    if not active.any():
        return NO_EVENTS
    reference = float(np.median(low[active]))
    hot = (low > reference + PLOSIVE_ABOVE_MEDIAN_DB) & (low - full > PLOSIVE_MIN_RATIO_DB)
    events = []
    for start, end in _runs(hot):
        time_s = start * PLOSIVE_FRAME_S
        near_onset = onsets_s.size and np.min(np.abs(onsets_s - time_s)) <= PLOSIVE_ONSET_WINDOW_S
        if (end - start) * PLOSIVE_FRAME_S <= PLOSIVE_MAX_S and near_onset:
            events.append(
                Event(time_s, (end - start) * PLOSIVE_FRAME_S, float(low[start:end].max()))
            )
    return _event_list(events)


@dataclass(frozen=True)
class Sibilance:
    ratio_p95_db: float | None
    peak_hz: float | None
    events: EventList


def sibilance(x: np.ndarray, frames: FrameFeatures) -> Sibilance:
    band = _band_level_db(x, SIBILANCE_BAND_HZ, SIBILANCE_FRAME_S, "bandpass")
    full = amp_to_db(frame_rms(x, int(SIBILANCE_FRAME_S * RATE)))
    count = min(band.size, full.size)
    band, full = band[:count], full[:count]
    centres = (np.arange(count) + 0.5) * SIBILANCE_FRAME_S
    active = active_mask_at(frames, centres)
    if not active.any():
        return Sibilance(None, None, NO_EVENTS)
    ratio = band - full
    reference = float(np.median(band[active]))
    hot = active & (band > reference + SIBILANCE_ABOVE_MEDIAN_DB) & (ratio > SIBILANCE_MIN_RATIO_DB)
    low_s, high_s = SIBILANCE_DURATION_S
    events = [
        Event(s * SIBILANCE_FRAME_S, (e - s) * SIBILANCE_FRAME_S, float(ratio[s:e].max()))
        for s, e in _runs(hot)
        if low_s <= (e - s) * SIBILANCE_FRAME_S <= high_s
    ]
    focus = hot if hot.any() else active
    hop = int(SIBILANCE_FRAME_S * RATE)
    chunks = [x[i * hop : (i + 1) * hop] for i in np.flatnonzero(focus)]
    joined = np.concatenate(chunks) if chunks else x
    freqs, psd = spectral.welch(joined, RATE, SIBILANCE_WELCH_SEGMENT)
    search = (freqs >= SIBILANCE_PEAK_SEARCH_HZ[0]) & (freqs <= SIBILANCE_PEAK_SEARCH_HZ[1])
    peak_hz = float(freqs[search][np.argmax(psd[search])])
    return Sibilance(float(np.percentile(ratio[active], 95)), peak_hz, _event_list(events))


def active_spectrum(x: np.ndarray, frames: FrameFeatures) -> tuple[np.ndarray, np.ndarray]:
    hop = int(FRAME_S * RATE)
    usable = min(frames.active.size * hop, x.size)
    mask = np.repeat(frames.active, hop)[:usable]
    voiced = x[:usable][mask] if mask.sum() > WELCH_SEGMENT else x
    return spectral.welch(voiced, RATE, WELCH_SEGMENT)


def bandwidth_hz(freqs: np.ndarray, psd: np.ndarray) -> float:
    """Highest frequency whose power density is within 50 dB of the spectrum's peak."""
    db = power_to_db(psd)
    carrying = np.flatnonzero(db >= db.max() - BANDWIDTH_EDGE_DB)
    return float(freqs[carrying[-1]]) if carrying.size else 0.0


def third_octave_db(freqs: np.ndarray, psd: np.ndarray) -> list[float]:
    levels = []
    for centre in THIRD_OCTAVE_CENTRES_HZ:
        lo, hi = centre / 2 ** (1 / 6), centre * 2 ** (1 / 6)
        band = (freqs >= lo) & (freqs < hi)
        power = psd[band].sum() if band.any() else psd[np.argmin(np.abs(freqs - centre))]
        levels.append(float(power_to_db(power)))
    reference = levels[REFERENCE_BAND_INDEX]
    return [round(level - reference, 2) for level in levels]


def room_decay_db_per_s(
    x: np.ndarray, frames: FrameFeatures, floor_db: float | None
) -> float | None:
    """Median energy decay slope just after phrase ends followed by at least 300 ms of gap."""
    levels = amp_to_db(frame_rms(x, int(FRAME_S * RATE)))
    slopes = []
    followers: list[Region | None] = [*frames.regions[1:], None]
    for current, following in zip(frames.regions, followers[: len(frames.regions)], strict=True):
        gap_end = following.start if following else levels.size
        if (gap_end - current.end) * FRAME_S < ROOM_MIN_GAP_S:
            continue
        lo = current.end + round(ROOM_FIT_S[0] / FRAME_S)
        hi = min(gap_end, current.end + round(ROOM_FIT_S[1] / FRAME_S), levels.size)
        tail = levels[lo:hi]
        if floor_db is not None:
            tail = tail[tail > floor_db + ROOM_ABOVE_FLOOR_DB]
        if tail.size >= 4:
            slopes.append(float(np.polyfit(np.arange(tail.size) * FRAME_S, tail, 1)[0]))
    return float(np.median(slopes)) if slopes else None


@dataclass(frozen=True)
class LevelConsistency:
    window_lufs: list[float | None]
    drift_lu: float | None
    spans: list[tuple[float, float, str, float]]


def level_consistency(x: np.ndarray, frames: FrameFeatures) -> LevelConsistency:
    """Short-term loudness every second over 3 s windows; drift is the 10th to 90th
    percentile spread of windows holding vocal; dips and jumps leave the median by 4 LU."""
    windows = loudness.windowed_k_weighted_lufs(x, RATE, LEVEL_WINDOW_S, LEVEL_HOP_S)
    ends = LEVEL_WINDOW_S + np.arange(windows.size) * LEVEL_HOP_S
    vocal = np.array(
        [
            frames.active[int((end - LEVEL_WINDOW_S) / FRAME_S) : int(end / FRAME_S)].mean() > 0.3
            for end in ends
        ],
        dtype=bool,
    )
    shown = [
        round(float(v), 2) if ok and np.isfinite(v) else None
        for v, ok in zip(windows, vocal, strict=True)
    ]
    values = windows[vocal & np.isfinite(windows)]
    if values.size < 2:
        return LevelConsistency(shown, None, [])
    median = float(np.median(values))
    p10, p90 = np.percentile(values, [10, 90])
    spans = []
    deviation = np.where(vocal & np.isfinite(windows), windows - median, 0.0)
    for kind, mask in (("dip", deviation < -LEVEL_SPAN_LU), ("jump", deviation > LEVEL_SPAN_LU)):
        for s, e in _runs(mask):
            start_s = ends[s] - LEVEL_WINDOW_S
            spans.append((start_s, float(ends[e - 1]), kind, float(deviation[s:e].mean())))
    spans.sort()
    return LevelConsistency(shown, float(p90 - p10), spans)


def clipping(x: np.ndarray) -> tuple[EventList, float]:
    starts, lengths = clip_runs(x)
    ratio = float(lengths.sum()) / max(1, x.size)
    return bounded_events(starts / RATE, lengths / RATE, np.zeros(starts.size)), ratio
