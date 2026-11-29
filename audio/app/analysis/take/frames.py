"""Frame features on a 10 ms grid at 16 kHz: level, YIN f0, periodicity, voicing, activity."""

from dataclasses import dataclass

import librosa
import numpy as np
from numpy.lib.stride_tricks import sliding_window_view

from app.analysis.measure import DIGITAL_SILENCE_DBFS, amp_to_db
from app.analysis.spectral import centred_segment, frame_count

RATE = 16_000
HOP = 160
FRAME_S = HOP / RATE
RMS_WINDOW = 320
YIN_WINDOW = 1024
PERIODICITY_WINDOW = 640
F0_MIN_HZ = 70.0
F0_MAX_HZ = 1000.0
VOICED_PERIODICITY = 0.5
ACTIVE_ABOVE_FLOOR_DB = 12.0
ACTIVE_BELOW_PEAK_DB = 50.0
VOICED_ABOVE_FLOOR_DB = 10.0
CLOSE_GAP_S = 0.12
MIN_REGION_S = 0.08
MIN_VOICED_IN_REGION_S = 0.03
FLOOR_PERCENTILE = 10
LOUD_PERCENTILE = 90
QUIET_WINDOW_S = 0.5
QUIET_WINDOW_MARGIN_DB = 1.0
CHUNK_FRAMES = 2000
YIN_CHUNK_FRAMES = 6000


@dataclass(frozen=True)
class Region:
    start: int
    end: int

    @property
    def start_s(self) -> float:
        return self.start * FRAME_S

    @property
    def end_s(self) -> float:
        return self.end * FRAME_S


@dataclass(frozen=True)
class FrameFeatures:
    rms_db: np.ndarray
    f0_hz: np.ndarray
    periodicity: np.ndarray
    voiced: np.ndarray
    active: np.ndarray
    regions: list[Region]
    frame_floor_db: float


def periodicity_at(y: np.ndarray, f0_hz: np.ndarray) -> np.ndarray:
    """Normalised autocorrelation of each 40 ms frame at its YIN period."""
    half = PERIODICITY_WINDOW // 2
    max_lag = int(np.ceil(RATE / F0_MIN_HZ))
    padded = np.pad(y.astype(np.float32), (half, half + max_lag))
    lags = np.clip(np.round(RATE / np.maximum(f0_hz, F0_MIN_HZ)).astype(int), 1, max_lag)
    out = np.zeros(f0_hz.size, dtype=np.float32)
    span = PERIODICITY_WINDOW + max_lag
    for first in range(0, f0_hz.size, CHUNK_FRAMES):
        count = min(CHUNK_FRAMES, f0_hz.size - first)
        frames = sliding_window_view(
            padded[first * HOP : first * HOP + (count - 1) * HOP + span], span
        )[::HOP]
        frames = frames[:count]
        base = frames[:, :PERIODICITY_WINDOW]
        lag = lags[first : first + count]
        index = np.arange(PERIODICITY_WINDOW)[None, :] + lag[:, None]
        shifted = np.take_along_axis(frames, index, axis=1)
        numerator = np.sum(base * shifted, axis=1)
        denominator = np.sqrt(np.sum(base**2, axis=1) * np.sum(shifted**2, axis=1))
        out[first : first + count] = np.where(
            denominator > 0, numerator / np.maximum(denominator, 1e-12), 0
        )
    return out


def regions_from_mask(mask: np.ndarray, close_gap: int, min_length: int) -> list[Region]:
    padded = np.concatenate([[False], mask, [False]])
    edges = np.flatnonzero(np.diff(padded.astype(np.int8)))
    runs = [Region(int(s), int(e)) for s, e in zip(edges[::2], edges[1::2], strict=True)]
    merged: list[Region] = []
    for run in runs:
        if merged and run.start - merged[-1].end <= close_gap:
            merged[-1] = Region(merged[-1].start, run.end)
        else:
            merged.append(run)
    return [r for r in merged if r.end - r.start >= min_length]


def sliding_sums(values: np.ndarray, window: int) -> np.ndarray:
    sums = np.cumsum(np.r_[0.0, values.astype(np.float64)])
    return sums[window:] - sums[:-window]


def quiet_level_db(rms_db: np.ndarray, audible: np.ndarray) -> float:
    """The 10th percentile of audible frame levels, or the quietest all-audible half second
    when that is lower: a dense take has too few quiet frames for the percentile to reach the
    noise, which then lands on quiet syllables and hides them from the activity mask."""
    percentile = float(np.percentile(rms_db[audible], FLOOR_PERCENTILE))
    window = round(QUIET_WINDOW_S / FRAME_S)
    if rms_db.size < window:
        return percentile
    all_audible = sliding_sums(~audible, window) == 0
    if not all_audible.any():
        return percentile
    quietest = float(np.min(sliding_sums(rms_db, window)[all_audible]) / window)
    return min(percentile, quietest + QUIET_WINDOW_MARGIN_DB)


def activity_floor_db(rms_db: np.ndarray) -> float:
    """The noise level the activity mask measures from. Digital silence (a muted or trimmed
    stretch) is not the room's noise, so it is left out; it stands in for the floor only when
    the audible frames hold no stretch quieter than the voice, so there is no noise to see."""
    audible = rms_db > DIGITAL_SILENCE_DBFS
    if not audible.any():
        return DIGITAL_SILENCE_DBFS
    floor = quiet_level_db(rms_db, audible)
    if audible.all():
        return floor
    loud = float(np.percentile(rms_db[audible], LOUD_PERCENTILE))
    return floor if floor <= loud - ACTIVE_ABOVE_FLOOR_DB else DIGITAL_SILENCE_DBFS


def yin(y16: np.ndarray) -> np.ndarray:
    """`librosa.yin` (centred) a chunk of frames at a time: YIN is per frame, and the whole-take
    call holds every frame's difference function at once (over 1 GB for 10 minutes)."""
    total = frame_count(y16.size, HOP)
    f0 = np.empty(total, dtype=np.float64)
    for first in range(0, total, YIN_CHUNK_FRAMES):
        last = min(total, first + YIN_CHUNK_FRAMES)
        f0[first:last] = librosa.yin(
            centred_segment(y16, YIN_WINDOW, HOP, first, last),
            fmin=F0_MIN_HZ,
            fmax=F0_MAX_HZ,
            sr=RATE,
            frame_length=YIN_WINDOW,
            hop_length=HOP,
            center=False,
        )
    return f0


def frame_features(y16: np.ndarray) -> FrameFeatures:
    rms = librosa.feature.rms(y=y16, frame_length=RMS_WINDOW, hop_length=HOP)[0]
    rms_db = amp_to_db(rms).astype(np.float32)
    f0 = yin(y16)[: rms_db.size]
    periodicity = periodicity_at(y16, f0)
    floor = activity_floor_db(rms_db)
    threshold = max(floor + ACTIVE_ABOVE_FLOOR_DB, float(rms_db.max()) - ACTIVE_BELOW_PEAK_DB)
    energetic = rms_db > threshold
    voiced = (periodicity >= VOICED_PERIODICITY) & (rms_db > floor + VOICED_ABOVE_FLOOR_DB)
    candidates = regions_from_mask(
        energetic, round(CLOSE_GAP_S / FRAME_S), round(MIN_REGION_S / FRAME_S)
    )
    min_voiced = round(MIN_VOICED_IN_REGION_S / FRAME_S)
    regions = [r for r in candidates if voiced[r.start : r.end].sum() >= min_voiced]
    active = np.zeros(rms_db.size, dtype=bool)
    for region in regions:
        active[region.start : region.end] = True
    return FrameFeatures(
        rms_db=rms_db,
        f0_hz=f0.astype(np.float32),
        periodicity=periodicity,
        voiced=voiced & active,
        active=active,
        regions=regions,
        frame_floor_db=floor,
    )
