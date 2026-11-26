"""Syllable nuclei (intensity peaks with 2 dB dips both sides, voiced, inside activity) and
the vowel onset before each: the steepest rise of 150 Hz to 1 kHz energy, where listeners
hear the syllable land."""

from dataclasses import dataclass

import numpy as np
from scipy import signal
from scipy.signal import find_peaks

from app.analysis.take.frames import FRAME_S, RATE, FrameFeatures

DIP_DB = 2.0
NUCLEUS_BELOW_PEAK_DB = 30.0
VOWEL_BAND_HZ = (150.0, 1000.0)
ONSET_WINDOW_S = 0.010
ONSET_LOOKBACK_S = 0.150
SMOOTH_FRAMES = 3


@dataclass(frozen=True)
class Nucleus:
    peak_s: float
    vowel_onset_s: float
    intensity_db: float


def _rise_curve(y16: np.ndarray) -> np.ndarray:
    sos = signal.butter(4, VOWEL_BAND_HZ, btype="band", fs=RATE, output="sos")
    band = signal.sosfiltfilt(sos, y16).astype(np.float64)
    window = int(ONSET_WINDOW_S * RATE)
    cumulative = np.concatenate([[0.0], np.cumsum(band**2)])
    index = np.arange(band.size)
    ahead = cumulative[np.minimum(index + window, band.size)] - cumulative[index]
    behind = cumulative[index] - cumulative[np.maximum(index - window, 0)]
    return ahead - behind


def find_nuclei(y16: np.ndarray, frames: FrameFeatures) -> list[Nucleus]:
    kernel = np.ones(SMOOTH_FRAMES) / SMOOTH_FRAMES
    intensity = np.convolve(frames.rms_db, kernel, mode="same")
    floor = float(intensity.max()) - NUCLEUS_BELOW_PEAK_DB
    peaks, _ = find_peaks(intensity, prominence=DIP_DB, height=floor)
    peaks = [p for p in peaks if frames.active[p] and frames.voiced[max(0, p - 2) : p + 3].any()]
    if not peaks:
        return []
    rise = _rise_curve(y16)
    lookback = int(ONSET_LOOKBACK_S * RATE)
    nuclei: list[Nucleus] = []
    previous_end = 0
    for peak in peaks:
        peak_sample = int(peak * FRAME_S * RATE)
        start = max(previous_end, peak_sample - lookback)
        end = max(start + 1, min(rise.size, peak_sample))
        onset = start + int(np.argmax(rise[start:end]))
        nuclei.append(Nucleus(peak * FRAME_S, onset / RATE, float(intensity[peak])))
        previous_end = peak_sample
    return nuclei
