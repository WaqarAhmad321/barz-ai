from pathlib import Path

import pytest

from tests.dsp.signals import synthetic_beat, synthetic_vocal
from tests.dsp.test_api import TAKE_S, _store_flac


@pytest.fixture
def take_key(storage_dir: Path) -> str:
    return _store_flac(storage_dir, synthetic_vocal(TAKE_S, seed=3).audio * 0.5, "take", "dsp-take")


@pytest.fixture
def beat_key(storage_dir: Path) -> str:
    return _store_flac(storage_dir, synthetic_beat(TAKE_S) * 0.7, "beat", "dsp-beat", 44100)
