"""Breaths: unvoiced, noise-like events of 120 to 800 ms outside vocal activity, with
1 to 6 kHz energy above that band's noise floor and a flat spectrum."""

from dataclasses import dataclass

import librosa
import numpy as np

from app.analysis.measure import power_to_db
from app.analysis.take.frames import FRAME_S, HOP, RATE, FrameFeatures, regions_from_mask

N_FFT = 512
BAND_HZ = (1000.0, 6000.0)
FLATNESS_BAND_HZ = (500.0, 6000.0)
ABOVE_FLOOR_DB = 6.0
MIN_FLATNESS = 0.2
MIN_BREATH_S = 0.12
MAX_BREATH_S = 0.8
MERGE_GAP_S = 0.05
FLOOR_PERCENTILE = 10


@dataclass(frozen=True)
class Breath:
    start_s: float
    end_s: float
    level_db: float


def find_breaths(y16: np.ndarray, frames: FrameFeatures) -> list[Breath]:
    spectrum = np.abs(librosa.stft(y16, n_fft=N_FFT, hop_length=HOP)) ** 2
    spectrum = spectrum[:, : frames.rms_db.size]
    freqs = librosa.fft_frequencies(sr=RATE, n_fft=N_FFT)
    band = (freqs >= BAND_HZ[0]) & (freqs < BAND_HZ[1])
    flat_band = (freqs >= FLATNESS_BAND_HZ[0]) & (freqs < FLATNESS_BAND_HZ[1])
    band_db = power_to_db(spectrum[band].sum(axis=0))
    flatness = librosa.feature.spectral_flatness(S=np.sqrt(spectrum[flat_band]))[0]
    inactive = ~frames.active
    if not inactive.any():
        return []
    floor = float(np.percentile(band_db[inactive], FLOOR_PERCENTILE))
    candidate = (
        inactive & ~frames.voiced & (band_db > floor + ABOVE_FLOOR_DB) & (flatness >= MIN_FLATNESS)
    )
    regions = regions_from_mask(
        candidate, round(MERGE_GAP_S / FRAME_S), round(MIN_BREATH_S / FRAME_S)
    )
    return [
        Breath(r.start_s, r.end_s, float(band_db[r.start : r.end].max()))
        for r in regions
        if r.end_s - r.start_s <= MAX_BREATH_S
    ]
