from pathlib import Path

import numpy as np
import pytest
import soundfile as sf

from app.core.audio_files import READ_BLOCK_FRAMES, read_audio, read_mono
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
