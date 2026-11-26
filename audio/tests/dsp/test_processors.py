import numpy as np
import pytest

from app.dsp.denoise import CHUNK_SAMPLES, denoise_window, find_quiet_frames
from app.dsp.double import double
from app.dsp.saturation import saturate
from tests.dsp.signals import SR, rms_db, synthetic_vocal, tone, white_noise


def _vocal_with_noise(noise_dbfs: float, duration_s: float = 14.0) -> tuple[np.ndarray, np.ndarray]:
    vocal = synthetic_vocal(duration_s, seed=21, noise_dbfs=None, pops=False)
    noisy = vocal.audio + white_noise(noise_dbfs, duration_s, 22)
    voiced = vocal.mask("voiced")
    return noisy, voiced


def test_denoise_lowers_noise_and_keeps_the_voice() -> None:
    noisy, voiced = _vocal_with_noise(-55.0)
    profile = find_quiet_frames(noisy, SR)
    assert profile.stationary
    out = denoise_window(noisy, SR, 0.9, profile, 0, noisy.size)
    lead = slice(0, round(1.2 * SR))
    assert rms_db(noisy[lead]) - rms_db(out[lead]) >= 10.0
    assert abs(rms_db(out[voiced]) - rms_db(noisy[voiced])) <= 1.5


def test_denoise_falls_back_without_quiet_audio() -> None:
    steady = tone(220.0, -12.0, 6.0) + white_noise(-50.0, 6.0, 3)
    profile = find_quiet_frames(steady, SR)
    assert not profile.stationary
    out = denoise_window(steady, SR, 0.6, profile, 0, steady.size)
    assert np.all(np.isfinite(out))


def test_denoise_range_equals_full_across_chunk_edges() -> None:
    noisy, _ = _vocal_with_noise(-55.0, duration_s=26.0)
    profile = find_quiet_frames(noisy, SR)
    full = denoise_window(noisy, SR, 0.8, profile, 0, noisy.size)
    start, stop = CHUNK_SAMPLES - 40_000, CHUNK_SAMPLES * 2 + 7_000
    part = denoise_window(noisy, SR, 0.8, profile, start, stop)
    assert np.array_equal(part, full[start:stop])


def test_saturation_mix_zero_is_identity() -> None:
    x = tone(440.0, -6.0, 1.0)
    assert np.array_equal(saturate(x, SR, 12.0, 0.2, 0.0), x)


def test_saturation_has_unity_small_signal_gain() -> None:
    x = tone(1000.0, -30.0, 2.0)
    out = saturate(x, SR, 6.0, 0.0, 1.0)
    middle = slice(SR // 2, -SR // 2)
    assert abs(rms_db(out[middle]) - rms_db(x[middle])) <= 0.1


@pytest.mark.parametrize("bias", [0.0, 0.2])
def test_no_audible_aliasing(bias: float) -> None:
    x = tone(15000.0, -6.0, 2.0)
    out = saturate(x, SR, 12.0, bias, 1.0)[SR // 2 : -SR // 2]
    spectrum = np.abs(np.fft.rfft(out * np.blackman(out.size))) ** 2
    freqs = np.fft.rfftfreq(out.size, 1 / SR)
    fundamental = np.abs(freqs - 15000.0) <= 30.0
    aliases = ~fundamental & (freqs >= 20.0)
    ratio_db = 10 * np.log10(spectrum[aliases].sum() / spectrum[fundamental].sum())
    assert ratio_db <= -70.0


def test_no_dc() -> None:
    x = tone(100.0, -3.0, 4.0)
    out = saturate(x, SR, 12.0, 0.3, 1.0)
    settled = out[2 * SR : -SR // 2]
    assert abs(float(settled.mean())) <= 1e-4


@pytest.mark.parametrize("amount", [0.6, 1.0])
def test_doubler_width_and_mono_sum(amount: float) -> None:
    vocal = synthetic_vocal(10.0, seed=4).audio
    stereo = double(vocal, SR, amount, 0)
    corr = float(np.corrcoef(stereo[0], stereo[1])[0, 1])
    assert 0.3 <= corr <= 0.95
    assert abs(rms_db(stereo.mean(axis=0)) - rms_db(vocal)) <= 1.5


def test_doubler_range_matches_full() -> None:
    vocal = synthetic_vocal(12.0, seed=4).audio
    full = double(vocal, SR, 0.8, 0)
    start = 4096 * 70
    part = double(vocal[start:], SR, 0.8, start)
    skip = SR // 10
    residual = np.max(np.abs(part[:, skip:] - full[:, start + skip :]))
    assert 20 * np.log10(residual / np.max(np.abs(full))) <= -60
