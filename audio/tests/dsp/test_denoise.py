import numpy as np

from app.dsp.denoise import CHUNK_SAMPLES, denoise_window, find_quiet_frames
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
