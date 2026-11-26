import numpy as np
import pyloudnorm
import pytest

from app.dsp.meters import (
    block_loudness,
    frame_power,
    integrated_lufs,
    loudness_range_lu,
    measure,
    noise_floor_dbfs,
    sample_peak_dbfs,
    true_peak_dbtp,
)
from tests.dsp.signals import SR, faded, synthetic_beat, synthetic_vocal, tone, white_noise


def test_true_peak_fs4_sine() -> None:
    t = np.arange(SR * 2) / SR
    x = faded(np.sin(2 * np.pi * (SR / 4) * t + np.pi / 4))
    assert sample_peak_dbfs(x) == pytest.approx(-3.01, abs=0.01)
    assert true_peak_dbtp(x) == pytest.approx(0.0, abs=0.1)


def test_true_peak_997hz_reads_its_level() -> None:
    x = tone(997.0, -6.0, 2.0)
    assert true_peak_dbtp(x) == pytest.approx(-6.0, abs=0.05)
    assert sample_peak_dbfs(x) == pytest.approx(-6.0, abs=0.05)


def test_true_peak_never_below_sample_peak_on_stereo_noise() -> None:
    x = np.vstack([white_noise(-12, 3.0, 1), white_noise(-12, 3.0, 2)])
    assert true_peak_dbtp(x) >= sample_peak_dbfs(x)


def test_silence_lufs_is_null() -> None:
    silence = np.zeros((2, SR * 3))
    measured = measure(silence, SR)
    assert measured.integrated_lufs is None
    assert measured.silent is True
    assert measured.true_peak_dbtp is None
    assert measured.plr_db is None
    assert integrated_lufs(tone(1000, -10, 0.3), SR) is None


def test_block_loudness_agrees_with_pyloudnorm() -> None:
    x = white_noise(-23, 10.0, 3)
    blocks = block_loudness(x, SR)
    reference = pyloudnorm.Meter(SR).integrated_loudness(x)
    assert float(np.median(blocks)) == pytest.approx(reference, abs=0.1)


def test_noise_floor_reads_steady_noise() -> None:
    assert noise_floor_dbfs(white_noise(-60, 5.0, 4), SR) == pytest.approx(-60, abs=0.5)


def test_measurements_are_finite_json() -> None:
    measured = measure(np.vstack([tone(440, -12, 4.0), tone(660, -12, 4.0)]), SR)
    assert measured.integrated_lufs is not None
    assert -1.0 <= (measured.correlation or 0) <= 1.0
    assert measured.model_dump_json()


@pytest.mark.parametrize("seconds", [12.0, 30.0])
def test_streaming_loudness_matches_pyloudnorm(seconds: float) -> None:
    beat = synthetic_beat(seconds) * 0.6
    song = beat + np.vstack([synthetic_vocal(seconds, seed=2).audio] * 2) * 0.5
    reference = pyloudnorm.Meter(SR)
    assert integrated_lufs(song, SR) == pytest.approx(
        reference.integrated_loudness(song.T), abs=0.01
    )
    assert loudness_range_lu(song, SR) == pytest.approx(reference.loudness_range(song.T), abs=0.05)


def test_frame_power_of_float32_stereo_is_the_float64_mix() -> None:
    stereo = np.vstack([white_noise(-20, 2.0, 5), white_noise(-26, 2.0, 6)])
    expected = frame_power(stereo.mean(axis=0), 1000)
    np.testing.assert_allclose(frame_power(stereo.astype(np.float32), 1000), expected, rtol=1e-6)
    assert frame_power(stereo, 1000).size == -(-stereo.shape[-1] // 1000)
