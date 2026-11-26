"""Beat grid: librosa's tracker with the tempo as prior, beats refined to their attacks, a
straight-line fit for constant-tempo beats, and a downbeat phase scorer."""

from dataclasses import dataclass

import librosa
import numpy as np

BEATS_PER_MEASURE = 4
CONSTANT_TEMPO_RMS_S = 0.010
ATTACK_SEARCH_S = 0.040
ATTACK_WINDOW_S = 0.002
OUTLIER_SIGMAS = 3.0
FIT_ITERATIONS = 3
MIN_BEATS_FOR_FIT = 8
TRACKER_TIGHTNESS = 400
ACTIVE_FRAME_S = 0.05
SILENCE_DBFS = -60.0
SILENCE_BELOW_PEAK_DB = 50.0
LINE_EDGE_BEATS = 0.05


@dataclass(frozen=True)
class Grid:
    beats_s: np.ndarray
    constant_tempo: bool
    drift_s: float
    period_s: float


@dataclass(frozen=True)
class Downbeat:
    phase: int
    confidence: float


def attack_curve(y: np.ndarray, sr: int) -> np.ndarray:
    """Energy in the next 2 ms minus energy in the previous 2 ms; peaks at onsets."""
    window = max(1, int(ATTACK_WINDOW_S * sr))
    cumulative = np.concatenate([[0.0], np.cumsum(y.astype(np.float64) ** 2)])
    n = y.size
    index = np.arange(n)
    ahead = cumulative[np.minimum(index + window, n)] - cumulative[index]
    behind = cumulative[index] - cumulative[np.maximum(index - window, 0)]
    return np.maximum(ahead - behind, 0.0)


def refine_to_attacks(times_s: np.ndarray, curve: np.ndarray, sr: int) -> np.ndarray:
    search = int(ATTACK_SEARCH_S * sr)
    refined = np.empty_like(times_s)
    for i, t in enumerate(times_s):
        centre = round(t * sr)
        lo, hi = max(0, centre - search), min(curve.size, centre + search)
        refined[i] = (lo + int(np.argmax(curve[lo:hi]))) / sr if hi > lo else t
    return refined


def fit_line(times_s: np.ndarray) -> tuple[float, float, np.ndarray, np.ndarray]:
    """Least squares of beat time on beat index, dropping 3-sigma outliers; returns
    (period, intercept, residuals of every beat, inlier mask)."""
    index = np.arange(times_s.size, dtype=np.float64)
    keep = np.ones(times_s.size, dtype=bool)
    period, intercept = 0.0, float(times_s[0])
    for _ in range(FIT_ITERATIONS):
        period, intercept = np.polyfit(index[keep], times_s[keep], 1)
        residuals = times_s - (intercept + period * index)
        spread = residuals[keep].std()
        new_keep = np.abs(residuals) <= max(OUTLIER_SIGMAS * spread, 1e-4)
        if new_keep.sum() < MIN_BEATS_FOR_FIT or np.array_equal(new_keep, keep):
            break
        keep = new_keep
    residuals = times_s - (intercept + period * index)
    return float(period), float(intercept), residuals, keep


def active_span(y: np.ndarray, sr: int) -> tuple[float, float]:
    """First and last moment the audio is above the silence floor."""
    frame = int(ACTIVE_FRAME_S * sr)
    rms = np.sqrt(np.convolve(y.astype(np.float64) ** 2, np.ones(frame) / frame, mode="same"))
    floor = max(10 ** (SILENCE_DBFS / 20), rms.max() * 10 ** (-SILENCE_BELOW_PEAK_DB / 20))
    loud = np.flatnonzero(rms > floor)
    if loud.size == 0:
        return 0.0, y.size / sr
    return loud[0] / sr, loud[-1] / sr


def _line_over_span(intercept: float, period: float, span: tuple[float, float]) -> np.ndarray:
    first = int(np.ceil((span[0] - intercept) / period - LINE_EDGE_BEATS))
    last = int(np.floor((span[1] - intercept) / period))
    return intercept + period * np.arange(first, last + 1)


def track_beats(oenv: np.ndarray, sr: int, hop: int, bpm: float, y: np.ndarray, hint: bool) -> Grid:
    _, frames = librosa.beat.beat_track(
        onset_envelope=oenv,
        sr=sr,
        hop_length=hop,
        bpm=bpm,
        tightness=TRACKER_TIGHTNESS,
        trim=False,
    )
    span = active_span(y, sr)
    tracked = librosa.frames_to_time(frames, sr=sr, hop_length=hop)
    tracked = tracked[(tracked >= span[0] - ATTACK_SEARCH_S) & (tracked <= span[1])]
    if tracked.size < MIN_BEATS_FOR_FIT:
        period = 60.0 / bpm
        return Grid(beats_s=tracked, constant_tempo=False, drift_s=0.0, period_s=period)
    refined = refine_to_attacks(tracked, attack_curve(y, sr), sr)
    period, intercept, residuals, inliers = fit_line(refined)
    if hint:
        period = 60.0 / bpm
        index = np.arange(refined.size)
        intercept = float(np.median(refined - period * index))
        residuals = refined - (intercept + period * index)
    rms = float(np.sqrt(np.mean(residuals[inliers] ** 2)))
    if rms < CONSTANT_TEMPO_RMS_S:
        phase = float(np.median(residuals[inliers]))
        line = _line_over_span(intercept + phase, period, span)
        drift = float(np.abs(residuals[inliers] - phase).max())
        return Grid(beats_s=line, constant_tempo=True, drift_s=drift, period_s=period)
    return Grid(
        beats_s=refined,
        constant_tempo=False,
        drift_s=float(np.abs(residuals).max()),
        period_s=float(np.median(np.diff(refined))),
    )


def _zscore(values: np.ndarray) -> np.ndarray:
    spread = values.std()
    return (values - values.mean()) / spread if spread > 0 else np.zeros_like(values)


def score_downbeat(
    beats_s: np.ndarray, low_onset: np.ndarray, chroma: np.ndarray, fps: float
) -> Downbeat:
    """Phase 0 to 3 whose beats carry the strongest low-frequency onsets and harmonic
    changes; confidence is its margin over the runner-up."""
    if beats_s.size < BEATS_PER_MEASURE:
        return Downbeat(phase=0, confidence=0.0)
    frames = np.clip(np.round(beats_s * fps).astype(int), 0, low_onset.size - 1)
    span = 2
    low = np.array([low_onset[max(0, f - span) : f + span + 1].max() for f in frames])
    change = np.zeros(frames.size)
    for i, f in enumerate(frames):
        before = chroma[:, max(0, f - int(fps)) : f].mean(axis=1) if f > 0 else None
        after = chroma[:, f : f + int(fps)].mean(axis=1)
        if before is not None and np.linalg.norm(before) > 0 and np.linalg.norm(after) > 0:
            change[i] = 1 - float(before @ after / (np.linalg.norm(before) * np.linalg.norm(after)))
    evidence = _zscore(low) + 0.5 * _zscore(change)
    scores = np.array([evidence[p::BEATS_PER_MEASURE].mean() for p in range(BEATS_PER_MEASURE)])
    order = np.argsort(-scores)
    best, second = scores[order[0]], scores[order[1]]
    spread = scores.max() - scores.min()
    confidence = float(np.clip((best - second) / spread, 0.0, 1.0)) if spread > 0 else 0.0
    return Downbeat(phase=int(order[0]), confidence=confidence)
