import librosa
import numpy as np
import pytest
from scipy import signal

from app.analysis import spectral

SR = 22_050


def _noise(samples: int, seed: int = 4) -> np.ndarray:
    return (np.random.default_rng(seed).standard_normal(samples) * 0.1).astype(np.float32)


@pytest.mark.parametrize("samples", [SR * 3 + 17, SR * 61 + 255])
def test_block_wise_harmonic_equals_librosa(samples: int) -> None:
    y = _noise(samples)
    assert np.array_equal(spectral.harmonic(y), librosa.effects.harmonic(y))


def test_block_wise_power_spectrogram_equals_librosa() -> None:
    y = _noise(SR * 30 + 99)
    expected = np.abs(librosa.stft(y, n_fft=2048, hop_length=256)) ** 2
    assert np.array_equal(spectral.power_spectrogram(y, 2048, 256), expected)


def test_block_wise_low_band_onset_strength_equals_librosa() -> None:
    y = _noise(SR * 30 + 99)
    options = {"n_mels": 16, "fmax": 200.0}
    expected = librosa.onset.onset_strength(y=y, sr=SR, hop_length=256, **options)
    assert np.array_equal(spectral.onset_strength(y, SR, 256, **options), expected)


def test_block_wise_onset_strength_matches_librosa_to_float32_rounding() -> None:
    y = _noise(SR * 30 + 99)
    expected = librosa.onset.onset_strength(y=y, sr=SR, hop_length=256)
    np.testing.assert_allclose(spectral.onset_strength(y, SR, 256), expected, rtol=1e-5)


@pytest.mark.parametrize(
    ("samples", "nperseg"),
    [(48_000 * 40 + 123, 4096), (48_000 * 3, 48_000), (48_000, 48_000), (2000, 1024)],
)
def test_block_wise_welch_equals_scipy(samples: int, nperseg: int) -> None:
    x = _noise(samples, seed=9)
    freqs, density = spectral.welch(x, 48_000, nperseg)
    expected_freqs, expected = signal.welch(x, 48_000, nperseg=min(nperseg, x.size))
    assert np.array_equal(freqs, expected_freqs)
    assert density.dtype == expected.dtype
    assert np.array_equal(density, expected)
