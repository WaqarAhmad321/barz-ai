"""Tempo salience from the onset envelope: autocorrelation times Fourier magnitude.

The autocorrelation has peaks at the beat period and its multiples (half, third tempo); the
Fourier magnitude has peaks at the beat rate and its harmonics (double, triple tempo). Their
product keeps the periodicity both agree on, which removes most octave ghosts while a real
half-time or double-time feel keeps both readings."""

from dataclasses import dataclass

import numpy as np
from scipy.signal import find_peaks

MIN_BPM = 40.0
MAX_BPM = 240.0
GRID_STEP_BPM = 0.25
MAX_CANDIDATES = 5
OCTAVE_TOLERANCE = 0.04
PREFERRED_BPM = (75.0, 160.0)
# Same range as the stems flow report (server modules/stems/flow.ts).
RAP_BPM = (60.0, 160.0)
# A pulse train with nothing at half its rate still reads about 0.1 there.
RAP_FOLD_RATIO = 0.15
FOURIER_BLOCK_BPMS = 32


@dataclass(frozen=True)
class TempoCandidate:
    bpm: float
    score: float


def bpm_axis(low: float = MIN_BPM / 2, high: float = MAX_BPM * 4) -> np.ndarray:
    return np.arange(low, high + GRID_STEP_BPM, GRID_STEP_BPM)


def autocorrelation_salience(oenv: np.ndarray, fps: float, bpms: np.ndarray) -> np.ndarray:
    centred = oenv - oenv.mean()
    n = centred.size
    spectrum = np.fft.rfft(centred, 2 * n)
    acf = np.fft.irfft(np.abs(spectrum) ** 2)[:n]
    acf = acf / np.maximum(np.arange(n, 0, -1), 1)
    if acf[0] <= 0:
        return np.zeros_like(bpms)
    acf = np.maximum(acf / acf[0], 0.0)
    lags = 60.0 * fps / bpms
    return np.interp(lags, np.arange(n), acf, right=0.0)


def fourier_salience(oenv: np.ndarray, fps: float, bpms: np.ndarray) -> np.ndarray:
    centred = (oenv - oenv.mean()) * np.hanning(oenv.size)
    times = np.arange(oenv.size) / fps
    freqs = bpms / 60.0
    out = np.empty(bpms.size)
    for start in range(0, bpms.size, FOURIER_BLOCK_BPMS):
        block = freqs[start : start + FOURIER_BLOCK_BPMS]
        out[start : start + FOURIER_BLOCK_BPMS] = np.abs(
            np.exp(-2j * np.pi * np.outer(block, times)) @ centred
        )
    peak = out.max()
    return out / peak if peak > 0 else out


def tempo_salience(oenv: np.ndarray, fps: float) -> tuple[np.ndarray, np.ndarray]:
    bpms = bpm_axis()
    salience = autocorrelation_salience(oenv, fps, bpms) * fourier_salience(oenv, fps, bpms)
    return bpms, salience


AMBIGUOUS_RATIO = 0.3
TATUM_MIN_SALIENCE = 0.25
TATUM_MAX_BPM = 1000.0
SUBDIVISION_RATIOS = (1.8, 4.4)
OCTAVE_FACTORS = (0.25, 0.5, 1.0, 2.0, 4.0)


@dataclass(frozen=True)
class TempoEstimate:
    bpm: float
    score: float
    confidence: float
    candidates: list[TempoCandidate]
    tatum_bpm: float


def _salience_at(bpms: np.ndarray, salience: np.ndarray, bpm: float) -> float:
    window = np.abs(bpms - bpm) <= bpm * OCTAVE_TOLERANCE
    return float(salience[window].max()) if window.any() else 0.0


def _peak_bpm(bpms: np.ndarray, salience: np.ndarray, bpm: float) -> float:
    window = np.flatnonzero(np.abs(bpms - bpm) <= bpm * OCTAVE_TOLERANCE)
    return float(bpms[window[np.argmax(salience[window])]]) if window.size else bpm


def _in_range(bpm: float) -> bool:
    return MIN_BPM <= bpm <= MAX_BPM


def tatum_bpm(oenv: np.ndarray, fps: float) -> float:
    """Fastest regular pulse: the shortest autocorrelation lag that repeats strongly, which
    is the hi-hat grid of most beats (an autocorrelation has no peaks above the pulse rate)."""
    bpms = np.arange(MIN_BPM, TATUM_MAX_BPM, GRID_STEP_BPM)
    acf = autocorrelation_salience(oenv, fps, bpms)
    peaks, _ = find_peaks(acf, height=TATUM_MIN_SALIENCE)
    return float(bpms[peaks].max()) if peaks.size else float(bpms[np.argmax(acf)])


def _subdivided(bpm: float, tatum: float) -> bool:
    low, high = SUBDIVISION_RATIOS
    return low <= tatum / bpm <= high


def _rap_reading(bpms: np.ndarray, salience: np.ndarray, bpm: float) -> float:
    """The half or double of a tempo outside 60 to 160 BPM when the audio also repeats at that
    rate; otherwise the tempo itself, so a bare fast pulse keeps its own label."""
    low, high = RAP_BPM
    if low <= bpm <= high:
        return bpm
    folded = _peak_bpm(bpms, salience, bpm / 2 if bpm > high else bpm * 2)
    plausible = _salience_at(bpms, salience, folded) >= RAP_FOLD_RATIO * _salience_at(
        bpms, salience, bpm
    )
    return folded if low <= folded <= high and plausible else bpm


def estimate_tempo(oenv: np.ndarray, fps: float, hint_bpm: float | None) -> TempoEstimate:
    """Label rule: among strong octave relatives, prefer the reading the beat's hi-hat grid
    subdivides (2 to 4 pulses per beat), then one inside 75 to 160 BPM, then the higher score.
    A reading left outside the rap range folds into it when its half or double is plausible."""
    bpms, salience = tempo_salience(oenv, fps)
    in_range = (bpms >= MIN_BPM) & (bpms <= MAX_BPM)
    peaks, _ = find_peaks(np.where(in_range, salience, 0.0))
    if peaks.size == 0:
        peaks = np.array([int(np.argmax(np.where(in_range, salience, 0.0)))])
    best = float(bpms[peaks[np.argmax(salience[peaks])]])
    tatum = tatum_bpm(oenv, fps)
    relatives = [
        _peak_bpm(bpms, salience, best * factor)
        for factor in OCTAVE_FACTORS
        if _in_range(best * factor)
    ]
    strongest = max(_salience_at(bpms, salience, bpm) for bpm in relatives)
    contenders = [
        bpm for bpm in relatives if _salience_at(bpms, salience, bpm) >= AMBIGUOUS_RATIO * strongest
    ]
    low, high = PREFERRED_BPM
    chosen = max(
        contenders,
        key=lambda bpm: (
            _subdivided(bpm, tatum),
            low <= bpm <= high,
            _salience_at(bpms, salience, bpm),
        ),
    )
    chosen = _rap_reading(bpms, salience, chosen) if hint_bpm is None else hint_bpm
    score = _salience_at(bpms, salience, chosen)
    rival = max(
        (_salience_at(bpms, salience, chosen * f) for f in (0.5, 2.0) if _in_range(chosen * f)),
        default=0.0,
    )
    confidence = 0.0 if score <= 0 else max(0.0, score * (1 - rival / score))
    candidates = _candidates(bpms, salience, peaks, chosen)
    return TempoEstimate(
        bpm=chosen,
        score=score,
        confidence=min(1.0, confidence),
        candidates=candidates,
        tatum_bpm=tatum,
    )


def _candidates(
    bpms: np.ndarray, salience: np.ndarray, peaks: np.ndarray, chosen: float
) -> list[TempoCandidate]:
    required = [chosen] + [chosen * f for f in (0.5, 2.0) if _in_range(chosen * f)]
    found = [TempoCandidate(bpm, _salience_at(bpms, salience, bpm)) for bpm in required]
    for index in peaks[np.argsort(-salience[peaks])]:
        bpm = float(bpms[index])
        if len(found) >= MAX_CANDIDATES:
            break
        if all(abs(bpm - c.bpm) > c.bpm * OCTAVE_TOLERANCE for c in found):
            found.append(TempoCandidate(bpm, float(salience[index])))
    return found
