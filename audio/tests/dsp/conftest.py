from pathlib import Path

import pytest

from tests.dsp.test_api import _store_flac, beat_audio, take_audio


@pytest.fixture
def take_key(storage_dir: Path) -> str:
    return _store_flac(storage_dir, take_audio(), "take", "dsp-take")


@pytest.fixture
def beat_key(storage_dir: Path) -> str:
    return _store_flac(storage_dir, beat_audio(), "beat", "dsp-beat", 44100)
