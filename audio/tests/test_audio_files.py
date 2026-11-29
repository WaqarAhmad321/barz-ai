from pathlib import Path

import numpy as np
import pytest
import soundfile as sf

from app.core.audio_files import (
    PEAK_DECIMALS,
    PEAKS_PER_SECOND,
    READ_BLOCK_FRAMES,
    compute_peaks,
    read_audio,
    read_mono,
)
from app.core.blockwise import BLOCK_SAMPLES, column_mean_squares
from app.core.errors import ErrorCode, ServiceError

SR = 48_000


def test_read_mono_is_the_channel_average_across_blocks(tmp_path: Path) -> None:
    rng = np.random.default_rng(5)
    stereo = (rng.standard_normal((READ_BLOCK_FRAMES * 2 + 777, 2)) * 0.2).astype(np.float32)
    path = tmp_path / "stereo.flac"
    sf.write(path, stereo, SR, subtype="PCM_24")
    samples, _ = read_audio(path)
    mono, rate = read_mono(path)
    assert rate == SR
    assert np.array_equal(mono, samples.mean(axis=1).astype(np.float32))


def test_read_mono_refuses_a_truncated_flac(tmp_path: Path) -> None:
    path = tmp_path / "cut.flac"
    noise = np.random.default_rng(6).standard_normal(SR * 3) * 0.1
    sf.write(path, noise.astype(np.float32), SR, subtype="PCM_16")
    data = path.read_bytes()
    path.write_bytes(data[: len(data) // 2])
    with pytest.raises(ServiceError) as caught:
        read_mono(path)
    assert caught.value.code == ErrorCode.AUDIO_UNREADABLE


def test_block_wise_peaks_and_channel_levels_equal_one_pass() -> None:
    rng = np.random.default_rng(8)
    stereo = (rng.standard_normal((BLOCK_SAMPLES * 2 + 4_321, 2)) * 0.3).astype(np.float32)
    magnitude = np.abs(stereo).max(axis=1)
    window = SR // PEAKS_PER_SECOND
    count = -(-magnitude.size // window)
    padded = np.zeros(count * window, dtype=np.float32)
    padded[: magnitude.size] = magnitude
    expected = np.minimum(padded.reshape(count, window).max(axis=1), 1.0)
    assert compute_peaks(stereo, SR) == [round(float(v), PEAK_DECIMALS) for v in expected]
    assert compute_peaks(stereo[:, 0], SR) == compute_peaks(stereo[:, :1], SR)
    expected_levels = np.mean(stereo.astype(np.float64) ** 2, axis=0)
    assert np.array_equal(column_mean_squares(stereo), expected_levels)
