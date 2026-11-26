from dataclasses import replace

import numpy as np
import pytest

from app.dsp.chain import DE_ESS_DETECTOR, DE_ESS_REFERENCE, PLOSIVE_DETECTOR
from app.dsp.dynamic_band import DynamicBandSettings, dynamic_band
from app.dsp.filters import Band
from app.dsp.resolve import BASE_DE_ESS_DEPTH_DB, BASE_DE_ESS_RATIO, BASE_DE_ESS_THRESHOLD_DB
from tests.dsp.signals import SR, band_level_db, rms_db, synthetic_vocal, voiced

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
