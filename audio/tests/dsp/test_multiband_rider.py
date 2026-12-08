import numpy as np
import pytest

from app.dsp.dynamic_band import multiband_compress
from app.dsp.filters import crossover_bands
from app.dsp.rider import ride, take_active_level_db
from tests.dsp.signals import SR, band_level_db, rms_db, seconds, tone, voiced, white_noise

CROSSOVERS_HZ = (250.0, 4000.0)
THRESHOLDS_DB = (-24.0, -24.0, -24.0)


def test_crossover_bands_add_back_to_the_input_with_lr4_slopes() -> None:
    noise = white_noise(-20.0, 4.0, 5)
    bands = crossover_bands(noise, *CROSSOVERS_HZ, SR)
    np.testing.assert_allclose(bands[0] + bands[1] + bands[2], noise, rtol=0, atol=1e-12)
    middle = slice(SR // 2, -SR // 2)
    reference = rms_db(tone(250.0, -6.0, 2.0)[middle])
    at_low = crossover_bands(tone(250.0, -6.0, 2.0), *CROSSOVERS_HZ, SR)
    at_high = crossover_bands(tone(4000.0, -6.0, 2.0), *CROSSOVERS_HZ, SR)
    assert rms_db(at_low[0][middle]) - reference == pytest.approx(-6.0, abs=0.1)
    assert rms_db(at_high[2][middle]) - reference == pytest.approx(-6.0, abs=0.1)
    octave_up = crossover_bands(tone(500.0, -6.0, 2.0), *CROSSOVERS_HZ, SR)
    assert rms_db(octave_up[0][middle]) - reference <= -24.0


def test_multiband_turns_down_the_loud_band_and_leaves_the_quiet_one() -> None:
    signal = tone(120.0, -6.0, 4.0) + tone(1000.0, -40.0, 4.0)
    result = multiband_compress(signal, SR, CROSSOVERS_HZ, THRESHOLDS_DB, 4.0)
    steady = slice(SR, -SR // 2)
    low_drop = band_level_db(signal[steady], 60, 200) - band_level_db(result.audio[steady], 60, 200)
    mid_drop = band_level_db(signal[steady], 800, 1250) - band_level_db(
        result.audio[steady], 800, 1250
    )
    assert low_drop >= 6.0
    assert abs(mid_drop) <= 0.2
    assert result.max_reduction_db >= 6.0


def test_multiband_below_every_threshold_returns_the_input() -> None:
    quiet = white_noise(-50.0, 3.0, 11)
    result = multiband_compress(quiet, SR, CROSSOVERS_HZ, THRESHOLDS_DB, 3.0)
    assert result.audio is quiet
    assert result.max_reduction_db == 0.0


def _phrases(first_db: float, second_db: float, gap_noise_db: float) -> np.ndarray:
    """Two 2 s phrases with a 1.5 s gap of low noise between them."""
    first = voiced(150.0, 2.0, first_db)
    gap = white_noise(gap_noise_db, 1.5, 3)
    second = voiced(140.0, 2.0, second_db)
    return np.concatenate([np.zeros(seconds(0.5)), first, gap, second, np.zeros(seconds(0.5))])


def _parts(x: np.ndarray) -> tuple[slice, slice, slice]:
    """The settled second half of each phrase, and the gap away from its edges."""
    first = slice(seconds(1.5), seconds(2.5))
    gap = slice(seconds(2.9), seconds(3.6))
    second = slice(seconds(5.0), seconds(6.0))
    return first, gap, second


def test_rider_evens_a_loud_and_a_quiet_phrase() -> None:
    take = _phrases(-14.0, -26.0, -70.0)
    target = take_active_level_db(take)
    assert target is not None
    ridden = ride(take, SR, target, 6.0, 300.0).audio
    first, _, second = _parts(take)
    before = rms_db(take[first]) - rms_db(take[second])
    after = rms_db(ridden[first]) - rms_db(ridden[second])
    assert before == pytest.approx(12.0, abs=0.2)
    assert after <= 4.0
    assert rms_db(ridden[second]) - rms_db(take[second]) == pytest.approx(6.0, abs=0.2)


def test_rider_holds_through_the_gap_and_never_rides_up_the_noise() -> None:
    even = _phrases(-18.0, -18.0, -60.0)
    target = take_active_level_db(even)
    assert target is not None
    ridden = ride(even, SR, target, 6.0, 300.0).audio
    _, gap, _ = _parts(even)
    assert abs(rms_db(ridden[gap]) - rms_db(even[gap])) <= 0.5
    loud_first = _phrases(-14.0, -26.0, -60.0)
    target = take_active_level_db(loud_first)
    assert target is not None
    ridden = ride(loud_first, SR, target, 6.0, 300.0).audio
    assert rms_db(ridden[gap]) <= rms_db(loud_first[gap]) + 0.1
    silence = np.zeros(seconds(2.0))
    assert not np.any(ride(silence, SR, -20.0, 6.0, 300.0).audio)
