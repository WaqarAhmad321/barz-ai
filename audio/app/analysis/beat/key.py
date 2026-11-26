"""Key from constant-Q chroma of the harmonic part against rotated Krumhansl-Kessler
profiles, with the bass register (below 250 Hz) weighted x1.5 since 808s carry the tonic.
Magnitudes are log-compressed first so quiet chord thirds still count next to a loud 808."""

from dataclasses import dataclass

import librosa
import numpy as np

KK_MAJOR = np.array([6.35, 2.23, 3.48, 2.33, 4.38, 4.09, 2.52, 5.19, 2.39, 3.66, 2.29, 2.88])
KK_MINOR = np.array([6.33, 2.68, 3.52, 5.38, 2.60, 3.53, 2.54, 4.75, 3.98, 2.69, 3.34, 3.17])
BASS_LIMIT_HZ = 250.0
BASS_WEIGHT = 1.5
CQT_FMIN_HZ = 32.70
CQT_BINS_PER_OCTAVE = 36
CQT_OCTAVES = 7
FULL_CONFIDENCE_MARGIN = 0.15
LOG_COMPRESSION = 100.0
NOTE_NAMES = ("C", "C#", "D", "Eb", "E", "F", "F#", "G", "Ab", "A", "Bb", "B")
CAMELOT_MAJOR = {0: 8, 7: 9, 2: 10, 9: 11, 4: 12, 11: 1, 6: 2, 1: 3, 8: 4, 3: 5, 10: 6, 5: 7}
CAMELOT_MINOR = {9: 8, 4: 9, 11: 10, 6: 11, 1: 12, 8: 1, 3: 2, 10: 3, 5: 4, 0: 5, 7: 6, 2: 7}


@dataclass(frozen=True)
class KeyChoice:
    pitch_class: int
    mode: str
    correlation: float


@dataclass(frozen=True)
class KeyEstimate:
    best: KeyChoice
    runner_up: KeyChoice
    confidence: float
    chroma: np.ndarray


def camelot(pitch_class: int, mode: str) -> str:
    table = CAMELOT_MAJOR if mode == "major" else CAMELOT_MINOR
    return f"{table[pitch_class]}{'B' if mode == 'major' else 'A'}"


def key_name(pitch_class: int, mode: str) -> str:
    return f"{NOTE_NAMES[pitch_class]} {mode}"


def weighted_chroma(harmonic: np.ndarray, sr: int, hop: int) -> np.ndarray:
    n_bins = CQT_BINS_PER_OCTAVE * CQT_OCTAVES
    cqt = np.abs(
        librosa.cqt(
            harmonic,
            sr=sr,
            hop_length=hop,
            fmin=CQT_FMIN_HZ,
            n_bins=n_bins,
            bins_per_octave=CQT_BINS_PER_OCTAVE,
        )
    )
    freqs = librosa.cqt_frequencies(n_bins, fmin=CQT_FMIN_HZ, bins_per_octave=CQT_BINS_PER_OCTAVE)
    peak = float(cqt.max())
    compressed = np.log1p(LOG_COMPRESSION * cqt / peak) if peak > 0 else cqt
    compressed[freqs < BASS_LIMIT_HZ] *= BASS_WEIGHT
    return librosa.feature.chroma_cqt(
        C=compressed,
        sr=sr,
        hop_length=hop,
        fmin=CQT_FMIN_HZ,
        bins_per_octave=CQT_BINS_PER_OCTAVE,
        norm=None,
    )


def estimate_key(chroma: np.ndarray) -> KeyEstimate:
    profile = chroma.sum(axis=1)
    choices: list[KeyChoice] = []
    for mode, template in (("major", KK_MAJOR), ("minor", KK_MINOR)):
        for tonic in range(12):
            rotated = np.roll(template, tonic)
            r = float(np.corrcoef(profile, rotated)[0, 1]) if profile.std() > 0 else 0.0
            choices.append(KeyChoice(pitch_class=tonic, mode=mode, correlation=r))
    ranked = sorted(choices, key=lambda c: -c.correlation)
    margin = ranked[0].correlation - ranked[1].correlation
    confidence = float(np.clip(margin / FULL_CONFIDENCE_MARGIN, 0.0, 1.0))
    return KeyEstimate(best=ranked[0], runner_up=ranked[1], confidence=confidence, chroma=chroma)
