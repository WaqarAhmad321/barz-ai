from dataclasses import replace

import numpy as np
import pytest

from app.dsp.chain import DE_ESS_DETECTOR, DE_ESS_REFERENCE, PLOSIVE_DETECTOR, render_chain
from app.dsp.dynamic_band import (
    DynamicBandSettings,
    compressor_settings,
    dynamic_band,
    linked_compress,
)
from app.dsp.filters import Band
from app.dsp.range import full_window
from app.dsp.resolve import (
    BASE_DE_ESS_DEPTH_DB,
    BASE_DE_ESS_RATIO,
    BASE_DE_ESS_THRESHOLD_DB,
    apply_settings,
    resolve_track,
)
from tests.dsp.signals import SR, band_level_db, faded, rms_db, synthetic_vocal, tone, voiced

DE_ESS_BAND = Band(5000.0, 10000.0)
DEFAULT_DE_ESS = DynamicBandSettings(
    band=DE_ESS_BAND,
    detector_band=DE_ESS_BAND,
    detector=DE_ESS_DETECTOR,
    reference=DE_ESS_REFERENCE,
    threshold_db=BASE_DE_ESS_THRESHOLD_DB,
    ratio=BASE_DE_ESS_RATIO,
    depth_db=BASE_DE_ESS_DEPTH_DB,
)


def test_de_ess_cuts_its_band_and_leaves_the_voice() -> None:
    vocal = synthetic_vocal(12.0, seed=11, pops=False).audio
    result = dynamic_band(vocal, SR, DEFAULT_DE_ESS)
    band_drop = band_level_db(vocal, 5000, 10000) - band_level_db(result.audio, 5000, 10000)
    voice_change = band_level_db(result.audio, 300, 3000) - band_level_db(vocal, 300, 3000)
    assert band_drop >= 6.0
    assert abs(voice_change) <= 0.5


def test_de_ess_is_transparent_below_threshold() -> None:
    vowel = voiced(140.0, 3.0, -20.0)
    result = dynamic_band(vowel, SR, DEFAULT_DE_ESS)
    residual = np.max(np.abs(result.audio - vowel)) / np.max(np.abs(vowel))
    assert residual == 0 or 20 * np.log10(residual) <= -100


def test_plosive_band_drops_in_pops_only() -> None:
    vocal = synthetic_vocal(12.0, seed=5, noise_dbfs=None, sibilant_dbfs=-60.0)
    settings = replace(PLOSIVE_DETECTOR, depth_db=10.0)
    result = dynamic_band(vocal.audio, SR, settings)
    pops = vocal.mask("pop")
    steady = vocal.mask("voiced") & ~pops
    for event in vocal.events:
        if event.kind == "pop":
            steady[max(0, event.start - 9600) : event.end + 9600] = False
    assert pops.any()
    pop_drop = band_level_db(vocal.audio[pops], 20, 160) - band_level_db(
        result.audio[pops], 20, 160
    )
    assert pop_drop >= 6.0
    assert abs(rms_db(result.audio[steady]) - rms_db(vocal.audio[steady])) <= 0.5


def test_unity_gain_returns_the_input_exactly() -> None:
    vocal = synthetic_vocal(4.0, seed=3).audio
    result = dynamic_band(vocal, SR, replace(DEFAULT_DE_ESS, depth_db=0.0))
    assert np.array_equal(result.audio, vocal)


def test_stereo_input_keeps_its_layout() -> None:
    vocal = synthetic_vocal(4.0, seed=3).audio
    stereo = np.vstack([vocal, 0.5 * vocal])
    result = dynamic_band(stereo, SR, DEFAULT_DE_ESS)
    assert result.audio.shape == stereo.shape
    np.testing.assert_allclose(result.audio[1], 0.5 * result.audio[0], atol=1e-12)


@pytest.mark.parametrize("depth", [3.0, 6.0, 12.0])
def test_reduction_never_exceeds_depth(depth: float) -> None:
    vocal = synthetic_vocal(6.0, seed=9, sibilant_dbfs=-12.0).audio
    result = dynamic_band(vocal, SR, replace(DEFAULT_DE_ESS, depth_db=depth, ratio=10.0))
    assert result.max_reduction_db <= depth + 1e-9


@pytest.mark.parametrize("f0_hz", [85.0, 95.0, 110.0])
def test_plosive_control_keeps_the_fundamental_of_deep_voices(f0_hz: float) -> None:
    vowel = faded(voiced(f0_hz, 4.0, -20.0))
    trap = apply_settings(resolve_track("trap", "main").chain, {"plosive": {"depth_db": 10.0}})
    off = apply_settings(trap, {"plosive": {"enabled": False}})
    with_plosive = render_chain(vowel, trap, full_window(vowel.size)).audio
    without = render_chain(vowel, off, full_window(vowel.size)).audio
    change = band_level_db(with_plosive, 20, 160) - band_level_db(without, 20, 160)
    assert abs(change) <= 0.3


@pytest.mark.parametrize(("ratio", "expected_db"), [(2.0, -15.0), (4.0, -17.5)])
def test_linked_compressor_static_curve(ratio: float, expected_db: float) -> None:
    sine = tone(1000.0, -10.0 + 3.0103, 3.0)
    stereo = np.vstack([sine, sine])
    out = linked_compress(stereo, SR, compressor_settings(-20.0, ratio, 10.0, 120.0, 20.0)).audio
    steady = slice(SR, 2 * SR)
    assert rms_db(out[0, steady]) == pytest.approx(expected_db, abs=0.3)
    np.testing.assert_array_equal(out[0], out[1])
