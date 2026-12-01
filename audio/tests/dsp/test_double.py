import numpy as np
import pytest

from app.dsp.double import double
from tests.dsp.signals import SR, rms_db, synthetic_vocal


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
