from collections.abc import Callable
from dataclasses import replace

import numpy as np
import pytest

from app.dsp.auto import HIGH_PASS_RANGE_HZ
from app.dsp.chain import (
    DE_ESS_DETECTOR,
    DE_ESS_REFERENCE,
    HIGH_PASS_ORDER,
    PLOSIVE_DETECTOR,
    input_gain_db,
    render_chain,
)
from app.dsp.dynamic_band import (
    DynamicBandSettings,
    compressor_settings,
    dynamic_band,
    linked_compress,
)
from app.dsp.filters import Band, db_to_gain, highpass
from app.dsp.models import ChainPlan
from app.dsp.range import full_window
from app.dsp.resolve import (
    BASE_DE_ESS_DEPTH_DB,
    BASE_DE_ESS_RATIO,
    BASE_DE_ESS_THRESHOLD_DB,
    apply_settings,
    resolve_track,
)
from tests.dsp.signals import (
    SR,
    VOWEL_FORMANTS,
    SyntheticVocal,
    band_level_db,
    faded,
    popped_phrase,
    proximity_vowel,
    rms_db,
    seconds,
    syllables,
    synthetic_vocal,
    tone,
    vibrato_vowel,
    voiced,
)

DE_ESS_BAND = Band(5000.0, 10000.0)
# The compressors after the stage already hold an uncut pop down, so less of the cut shows here.
POP_OUTPUT_DROP_DB = 2.0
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


PLOSIVE_TEST_DEPTH_DB = 10.0
AUTO_HIGH_PASS_HZ = HIGH_PASS_RANGE_HZ[0]
TRAP_HIGH_PASS_HZ = resolve_track("trap", "main").chain.high_pass.cutoff_hz
POP_SPAN_S = 0.2
REAL_POPS: dict[str, Callable[[], SyntheticVocal]] = {
    "vocal with noise pops": lambda: synthetic_vocal(
        12.0, seed=5, noise_dbfs=None, sibilant_dbfs=-60.0
    ),
    "90 Hz thumps, peak 0.9, f0 95": lambda: popped_phrase(95.0, "90", 0.9),
    "120 Hz thumps, peak 0.6, f0 140": lambda: popped_phrase(140.0, "120", 0.6),
    "turbulence, peak 0.6, f0 95": lambda: popped_phrase(95.0, "noise", 0.6),
    "turbulence, peak 0.9, f0 140": lambda: popped_phrase(140.0, "noise", 0.9),
}


def _plosive_input(x: np.ndarray, high_pass_hz: float) -> np.ndarray:
    """What the plosive stage receives: the take at the chain's input gain, high-passed."""
    gained = x * db_to_gain(input_gain_db(x, 0.0))
    return highpass(gained, high_pass_hz, SR, HIGH_PASS_ORDER)


def _plosive_stage(x: np.ndarray) -> np.ndarray:
    return dynamic_band(x, SR, replace(PLOSIVE_DETECTOR, depth_db=PLOSIVE_TEST_DEPTH_DB)).audio


def _low_band_change(before: np.ndarray, after: np.ndarray) -> float:
    return band_level_db(after, 20, 160) - band_level_db(before, 20, 160)


def _deep_trap_plans(high_pass_hz: float) -> tuple[ChainPlan, ChainPlan]:
    changes = {
        "plosive": {"depth_db": PLOSIVE_TEST_DEPTH_DB},
        "high_pass": {"cutoff_hz": high_pass_hz},
    }
    on = apply_settings(resolve_track("trap", "main").chain, changes)
    return on, apply_settings(on, {"plosive": {"enabled": False}})


@pytest.mark.parametrize("high_pass_hz", [AUTO_HIGH_PASS_HZ, TRAP_HIGH_PASS_HZ])
@pytest.mark.parametrize("name", list(REAL_POPS))
def test_plosive_stage_cuts_real_pops_after_the_high_pass(name: str, high_pass_hz: float) -> None:
    vocal = REAL_POPS[name]()
    pops = vocal.mask("pop")
    stage_input = _plosive_input(vocal.audio, high_pass_hz)
    assert _low_band_change(stage_input[pops], _plosive_stage(stage_input)[pops]) <= -6.0


@pytest.mark.parametrize("high_pass_hz", [AUTO_HIGH_PASS_HZ, TRAP_HIGH_PASS_HZ])
def test_plosive_stage_leaves_the_voice_between_pops(high_pass_hz: float) -> None:
    vocal = REAL_POPS["vocal with noise pops"]()
    steady = vocal.mask("voiced")
    for event in vocal.events:
        if event.kind == "pop":
            steady[max(0, event.start - seconds(POP_SPAN_S)) : event.end + seconds(POP_SPAN_S)] = (
                False
            )
    stage_input = _plosive_input(vocal.audio, high_pass_hz)
    output = _plosive_stage(stage_input)
    assert abs(_low_band_change(stage_input[steady], output[steady])) <= 0.5


@pytest.mark.parametrize("name", ["90 Hz thumps, peak 0.9, f0 95", "turbulence, peak 0.6, f0 95"])
def test_pops_stay_cut_at_the_chain_output(name: str) -> None:
    vocal = REAL_POPS[name]()
    pops = vocal.mask("pop")
    on, off = _deep_trap_plans(AUTO_HIGH_PASS_HZ)
    window = full_window(vocal.audio.size)
    cut = render_chain(vocal.audio, on, window).audio
    kept = render_chain(vocal.audio, off, window).audio
    assert _low_band_change(kept[..., pops], cut[..., pops]) <= -POP_OUTPUT_DROP_DB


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


@pytest.mark.parametrize("tilt", [1.5, 2.0])
@pytest.mark.parametrize("shape", sorted(VOWEL_FORMANTS))
@pytest.mark.parametrize("f0_hz", [85.0, 95.0, 110.0])
def test_plosive_control_keeps_deep_close_mic_vowels(f0_hz: float, shape: str, tilt: float) -> None:
    vowel = faded(proximity_vowel(f0_hz, 2.0, shape, tilt))
    on, off = _deep_trap_plans(AUTO_HIGH_PASS_HZ)
    window = full_window(vowel.size)
    with_plosive = render_chain(vowel, on, window).audio
    without = render_chain(vowel, off, window).audio
    assert abs(_low_band_change(without, with_plosive)) <= 0.5


DEEP_VOICES: dict[str, Callable[[], np.ndarray]] = {
    "deep syllables": lambda: syllables(
        list(np.random.default_rng(3).uniform(85, 110, 16)), 2.0, seed=1
    ),
    "pitch crossing 160 Hz": lambda: syllables([95.0, 150.0] * 8, 1.5, seed=2),
    "short shouts between silences": lambda: syllables(
        list(np.random.default_rng(9).uniform(85, 110, 8)), 2.0, seed=3, gap_s=(0.4, 0.6)
    ),
    "vibrato across 160 Hz": lambda: vibrato_vowel(160.0, 0.06, 6.5, 3.0, 2.0),
}


@pytest.mark.parametrize("name", list(DEEP_VOICES))
def test_plosive_stage_keeps_moving_deep_voices(name: str) -> None:
    stage_input = _plosive_input(DEEP_VOICES[name](), AUTO_HIGH_PASS_HZ)
    assert abs(_low_band_change(stage_input, _plosive_stage(stage_input))) <= 0.5


@pytest.mark.parametrize(("ratio", "expected_db"), [(2.0, -15.0), (4.0, -17.5)])
def test_linked_compressor_static_curve(ratio: float, expected_db: float) -> None:
    sine = tone(1000.0, -10.0 + 3.0103, 3.0)
    stereo = np.vstack([sine, sine])
    out = linked_compress(stereo, SR, compressor_settings(-20.0, ratio, 10.0, 120.0, 20.0)).audio
    steady = slice(SR, 2 * SR)
    assert rms_db(out[0, steady]) == pytest.approx(expected_db, abs=0.3)
    np.testing.assert_array_equal(out[0], out[1])
