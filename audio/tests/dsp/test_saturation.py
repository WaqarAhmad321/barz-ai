import numpy as np
import pytest

from app.dsp.saturation import saturate
from tests.dsp.signals import SR, rms_db, tone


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


def test_saturation_keeps_the_top_octave() -> None:
    x = tone(21000.0, -40.0, 2.0)
    out = saturate(x, SR, 6.0, 0.2, 1.0)
    middle = slice(SR // 2, -SR // 2)
    assert abs(rms_db(out[middle]) - rms_db(x[middle])) <= 0.5
