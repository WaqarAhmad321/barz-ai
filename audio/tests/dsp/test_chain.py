import numpy as np
import pytest
from pedalboard import Compressor, HighpassFilter, PeakFilter
from pydantic import ValidationError

from app.dsp.auto import PlosiveMeasure, TakeAnalysis, auto_engineer
from app.dsp.chain import breath_gain, hum_notches, input_gain_db, render_chain, safety_limit
from app.dsp.filters import db_to_gain, highpass, run_plugins
from app.dsp.hashing import settings_hash
from app.dsp.meters import integrated_lufs, noise_floor_dbfs, sample_peak_dbfs
from app.dsp.models import DEFAULT_STAGE_ORDER, STAGE_ORDER, BreathStage, ChainPlan, TimeRange
from app.dsp.plan import plan_hash
from app.dsp.presets import PRESETS
from app.dsp.range import full_window
from app.dsp.resolve import apply_settings, compressor_makeup_db, resolve_track
from tests.dsp.signals import SR, rms_db, synthetic_vocal, tone, white_noise

OPTIONAL_STAGES = [stage for stage in STAGE_ORDER if stage not in ("input", "output")]


def _level_change_db(before: np.ndarray, after: np.ndarray) -> float:
    middle = slice(SR // 2, -SR // 2)
    return rms_db(np.atleast_2d(after)[..., middle]) - rms_db(np.atleast_2d(before)[..., middle])


def _plan(**settings: dict[str, object]) -> ChainPlan:
    return apply_settings(resolve_track("clean", "main").chain, dict(settings))


def test_stage_order_matches_spec() -> None:
    assert STAGE_ORDER == (
        "input",
        "hum",
        "denoise",
        "high_pass",
        "plosive",
        "breath",
        "gate",
        "rider",
        "eq_corrective",
        "compressor",
        "parallel",
        "multiband",
        "eq_tone",
        "de_ess",
        "color",
        "saturation",
        "double",
        "output",
    )


def test_rider_and_multiband_wait_for_bypass_off() -> None:
    default = resolve_track("trap", "main").chain
    assert not default.rider.enabled
    assert not default.multiband.enabled
    assert default.stage_order == DEFAULT_STAGE_ORDER
    on = resolve_track("trap", "main", bypass={"rider": False, "multiband": False}).chain
    assert on.rider.enabled
    assert on.multiband.enabled
    off = resolve_track("trap", "main", bypass={"rider": True, "multiband": True}).chain
    assert off == default


def test_stage_order_changes_the_render_and_the_hash() -> None:
    take = synthetic_vocal(6.0, seed=9).audio * 0.5
    default = resolve_track("trap", "main").chain
    order = ("saturation", *(stage for stage in DEFAULT_STAGE_ORDER if stage != "saturation"))
    moved = resolve_track("trap", "main", stage_order=order).chain
    assert moved.stage_order == order
    assert plan_hash(moved) != plan_hash(default)
    first = render_chain(take, default, full_window(take.size))
    second = render_chain(take, moved, full_window(take.size))
    assert np.max(np.abs(first.audio - second.audio)) > 1e-3
    stages = [entry.stage for entry in second.stage_report]
    assert stages.index("saturation") < stages.index("eq_corrective")


@pytest.mark.parametrize(
    "order",
    [
        DEFAULT_STAGE_ORDER[:-1],
        (*DEFAULT_STAGE_ORDER[:-1], "compressor"),
        (*DEFAULT_STAGE_ORDER[:-1], "gate"),
        (*DEFAULT_STAGE_ORDER, "double"),
    ],
)
def test_stage_order_must_be_a_permutation(order: tuple[str, ...]) -> None:
    data = resolve_track("trap", "main").chain.model_dump()
    with pytest.raises(ValidationError):
        ChainPlan.model_validate({**data, "stage_order": list(order)})


def test_a_plan_stored_before_the_new_stages_keeps_its_hash() -> None:
    plan = resolve_track("drill", "adlib").chain
    stored = plan.model_dump(mode="json", exclude={"rider", "multiband", "stage_order"})
    restored = ChainPlan.model_validate(stored)
    assert restored == plan
    assert plan_hash(restored) == plan_hash(plan) == settings_hash(stored)


def test_rider_and_multiband_run_in_the_chain() -> None:
    take = synthetic_vocal(8.0, seed=4).audio * 0.5
    plan = resolve_track("clean", "main", bypass={"rider": False, "multiband": False}).chain
    plan = apply_settings(plan, {"multiband": {"low_threshold_db": -50.0, "ratio": 6.0}})
    result = render_chain(take, plan, full_window(take.size))
    report = {entry.stage: entry for entry in result.stage_report}
    assert report["rider"].applied
    assert report["multiband"].applied
    assert report["multiband"].reduction_max_db is not None
    assert report["multiband"].reduction_max_db > 1.0
    assert sample_peak_dbfs(result.audio) <= plan.output.ceiling_db + 1e-6


def test_input_stage_normalises_to_minus_20_lufs() -> None:
    take = white_noise(-30.0, 6.0, 1)
    take *= db_to_gain(-30.0 - integrated_lufs(take, SR))
    gain = input_gain_db(take, 0.0)
    assert integrated_lufs(take * db_to_gain(gain), SR) == pytest.approx(-20.0, abs=0.1)
    assert input_gain_db(take, 3.0) == pytest.approx(gain + 3.0)
    assert input_gain_db(np.zeros(SR), 2.0) == 2.0


def test_high_pass_24db_per_octave() -> None:
    assert _level_change_db(tone(50, -6, 3), highpass(tone(50, -6, 3), 100, SR)) <= -18.0
    assert abs(_level_change_db(tone(1000, -6, 3), highpass(tone(1000, -6, 3), 100, SR))) <= 0.1


def test_peak_filter_gain() -> None:
    x = tone(1000, -12, 3)
    assert _level_change_db(x, run_plugins(x, SR, [PeakFilter(1000, 6.0, 1.0)])) == pytest.approx(
        6.0, abs=0.2
    )


def test_compressor_static_curve() -> None:
    x = tone(1000, -10, 3)
    out = run_plugins(x, SR, [Compressor(-20.0, 4.0, 1.0, 100.0)])
    steady = out[SR : 2 * SR]
    assert 20 * np.log10(np.max(np.abs(steady))) == pytest.approx(-17.5, abs=0.5)


def test_dynamics_apply_makeup() -> None:
    plan = resolve_track("clean", "main").chain
    assert plan.compressor.makeup_db == pytest.approx(compressor_makeup_db(plan.compressor))
    assert plan.compressor.makeup_db > 0
    take = synthetic_vocal(8.0, seed=2).audio
    quiet = apply_settings(plan, {"compressor": {"makeup_db": 0.0}, "output": {"ceiling_db": -0.5}})
    loud = apply_settings(quiet, {"compressor": {"makeup_db": 6.0}})
    a = render_chain(
        take, apply_settings(quiet, {"saturation": {"enabled": False}}), full_window(take.size)
    )
    b = render_chain(
        take, apply_settings(loud, {"saturation": {"enabled": False}}), full_window(take.size)
    )
    gain = integrated_lufs(b.audio, SR) - integrated_lufs(a.audio, SR)
    assert gain == pytest.approx(6.0, abs=1.0)


def test_hum_notch_50hz() -> None:
    plugins = hum_notches(50, -30.0)
    for freq in (50, 100, 150, 200):
        x = tone(freq, -12, 4)
        assert _level_change_db(x, run_plugins(x, SR, plugins)) <= -20.0
    x = tone(1000, -12, 3)
    assert abs(_level_change_db(x, run_plugins(x, SR, plugins))) <= 0.5


def test_short_buffer_layout() -> None:
    buffer = np.zeros((2, 1))
    buffer[0, 0] = 1.0
    out = run_plugins(buffer, SR, [HighpassFilter(1000)])
    assert out.shape == (2, 1)
    assert out[1, 0] == 0.0


@pytest.mark.parametrize("stage", OPTIONAL_STAGES)
def test_stage_bypass_changes_the_stem(stage: str) -> None:
    take = synthetic_vocal(8.0, seed=6).audio
    plan = _plan(
        hum={"enabled": True},
        gate={"enabled": True, "threshold_db": -45.0},
        breath={"enabled": True, "regions": [TimeRange(start_ms=4000, end_ms=4400).model_dump()]},
        eq_corrective={"bells": [{"freq_hz": 300.0, "gain_db": -4.0, "q": 1.4}]},
        double={"enabled": True, "amount": 0.6},
        color={"enabled": True, "low_pass_hz": 7000.0, "bit_depth": 12.0},
        rider={"enabled": True},
        multiband={"enabled": True, "low_threshold_db": -45.0},
    )
    on = render_chain(take, plan, full_window(take.size)).audio
    off = render_chain(
        take, apply_settings(plan, {stage: {"enabled": False}}), full_window(take.size)
    ).audio
    assert on.shape[-1] == off.shape[-1]
    assert not np.array_equal(on[0], off[0])


def test_bypassing_every_stage_leaves_input_gain_and_limiter() -> None:
    take = synthetic_vocal(6.0, seed=8).audio
    plan = _plan(**{stage: {"enabled": False} for stage in OPTIONAL_STAGES})
    rendered = render_chain(take, plan, full_window(take.size))
    expected = safety_limit(np.atleast_2d(take * db_to_gain(rendered.input_gain_db)), -1.0)
    assert np.array_equal(rendered.audio, expected)


def test_stem_peak_stays_under_ceiling() -> None:
    take = synthetic_vocal(8.0, seed=10).audio * 4
    for ceiling in (-1.0, -3.0):
        plan = _plan(output={"ceiling_db": ceiling}, compressor={"makeup_db": 18.0})
        stem = render_chain(take, plan, full_window(take.size)).audio
        assert sample_peak_dbfs(stem) <= ceiling


def test_breath_regions_lowered_with_fades_and_outside_unchanged() -> None:
    take = white_noise(-30.0, 4.0, 12)
    plan = _plan(**{stage: {"enabled": False} for stage in OPTIONAL_STAGES})
    plan = apply_settings(
        plan,
        {
            "breath": {
                "enabled": True,
                "depth_db": 6.0,
                "regions": [{"start_ms": 1000, "end_ms": 1500}],
            }
        },
    )
    base = render_chain(
        take, apply_settings(plan, {"breath": {"enabled": False}}), full_window(take.size)
    )
    shaped = render_chain(take, plan, full_window(take.size))
    ratio = shaped.audio[0] / np.where(base.audio[0] == 0, 1, base.audio[0])
    inside = slice(round(1.1 * SR), round(1.4 * SR))
    assert np.allclose(ratio[inside], db_to_gain(-6.0), atol=1e-6)
    outside = np.r_[0 : SR - 1, round(1.5 * SR) + 1 : 4 * SR]
    assert np.allclose(ratio[outside], 1.0, atol=1e-6)
    fade = ratio[SR : SR + 720]
    assert np.all(np.diff(fade) <= 1e-9)


def test_denoise_fallback_is_recorded() -> None:
    take = tone(220.0, -12.0, 6.0) + white_noise(-50.0, 6.0, 3)
    result = render_chain(
        take, _plan(denoise={"enabled": True, "amount": 0.6}), full_window(take.size)
    )
    assert [action.code for action in result.actions] == ["denoise_fallback"]
    report = {entry.stage: entry for entry in result.stage_report}
    assert report["denoise"].mode == "fallback"


def test_denoise_stage_reports_the_noise_floor_drop() -> None:
    vocal = synthetic_vocal(12.0, seed=21, noise_dbfs=-55.0, pops=False).audio
    result = render_chain(
        vocal, _plan(denoise={"enabled": True, "amount": 0.9}), full_window(vocal.size)
    )
    report = {entry.stage: entry for entry in result.stage_report}["denoise"]
    assert report.mode == "stationary"
    assert report.noise_floor_before_dbfs - report.noise_floor_after_dbfs >= 10.0


def test_auto_noise_control_lowers_the_matched_noise_floor_by_10_db() -> None:
    vocal = synthetic_vocal(20.0, seed=5, noise_dbfs=-48.0).audio * 0.4
    analysis = TakeAnalysis(
        integrated_lufs=integrated_lufs(vocal, SR),
        active_level_dbfs=-28.0,
        noise_floor_dbfs=noise_floor_dbfs(vocal, SR),
        snr_db=28.0,
        true_peak_dbtp=-6.0,
        clipped_sample_ratio=0.0,
        crest_factor_db=14.0,
        f0_median_hz=140.0,
        f0_p10_hz=120.0,
        hum=None,
        sibilance=None,
        plosives=PlosiveMeasure(per_minute=1.0),
        breaths=[],
        spectrum_third_octave_db=[],
    )
    for style in ("clean", "trap"):
        auto = auto_engineer("main", PRESETS[style], analysis)
        stem = render_chain(
            vocal, resolve_track(style, "main", auto=auto).chain, full_window(vocal.size)
        )

        def floor(x: np.ndarray) -> float:
            return noise_floor_dbfs(x * db_to_gain(-20.0 - integrated_lufs(x, SR)), SR)

        assert floor(vocal) - floor(stem.audio) >= 10.0


def test_breath_gain_only_builds_the_window() -> None:
    stage = BreathStage(
        enabled=True, depth_db=6.0, regions=[TimeRange(start_ms=1000, end_ms=600_000)]
    )
    full = breath_gain(stage, 0, 6 * SR)
    window = breath_gain(stage, 3 * SR, SR)
    assert window.shape == (SR,)
    np.testing.assert_array_equal(window, full[3 * SR : 4 * SR])
    assert np.allclose(window, db_to_gain(-6.0))


def test_stage_report_runs_in_stage_order() -> None:
    take = synthetic_vocal(6.0, seed=6).audio
    plan = _plan(hum={"enabled": True}, double={"enabled": True, "amount": 0.5})
    report = render_chain(take, plan, full_window(take.size)).stage_report
    assert [entry.stage for entry in report] == list(STAGE_ORDER)


def _only(stage: str, **settings: dict[str, object]) -> ChainPlan:
    """Every optional stage off except `stage`, with the input stage's -20 LUFS gain."""
    off = {name: {"enabled": False} for name in OPTIONAL_STAGES if name != stage}
    return apply_settings(resolve_track("clean", "main").chain, off | settings)


def _stage_gain_db(x: np.ndarray, plan: ChainPlan, stage: str) -> float:
    on = render_chain(x, plan, full_window(x.size)).audio
    off = render_chain(
        x, apply_settings(plan, {stage: {"enabled": False}}), full_window(x.size)
    ).audio
    return _level_change_db(off, on)


def test_compressor_stage_static_curve() -> None:
    plan = _only(
        "compressor",
        compressor={
            "peak_threshold_db": -27.0,
            "peak_ratio": 4.0,
            "leveler_threshold_db": 0.0,
            "makeup_db": 0.0,
        },
        output={"ceiling_db": -0.5},
    )
    x = tone(1000.0, -10.0, 4.0)
    out = render_chain(x, plan, full_window(x.size)).audio[0]
    peak_in = 20 * np.log10(
        np.max(
            np.abs(
                render_chain(
                    x, apply_settings(plan, {"compressor": {"enabled": False}}), full_window(x.size)
                ).audio[0][SR : 3 * SR]
            )
        )
    )
    expected = -27.0 + (peak_in + 27.0) / 4.0
    steady = out[SR : 3 * SR]
    assert 20 * np.log10(np.max(np.abs(steady))) == pytest.approx(expected, abs=0.5)


@pytest.mark.parametrize(
    ("stage", "settings", "freq_hz", "expected_db"),
    [
        ("eq_corrective", {"bells": [{"freq_hz": 1000.0, "gain_db": -6.0, "q": 1.0}]},
         1000.0, -6.0),
        ("eq_tone", {"warmth_db": 0.0, "presence_hz": 3000.0, "presence_db": 4.0,
                     "air_db": 0.0}, 3000.0, 4.0),
        ("eq_tone", {"warmth_hz": 200.0, "warmth_db": -5.0, "presence_db": 0.0,
                     "air_db": 0.0}, 200.0, -5.0),
        ("eq_tone", {"warmth_db": 0.0, "presence_db": 0.0, "air_hz": 8000.0,
                     "air_db": 5.0}, 18000.0, 5.0),
    ],
)  # fmt: skip
def test_eq_stages_hit_their_gain(
    stage: str, settings: dict[str, object], freq_hz: float, expected_db: float
) -> None:
    plan = _only(stage, **{stage: {"enabled": True, **settings}}, output={"ceiling_db": -0.5})
    x = tone(freq_hz, -30.0, 3.0)
    assert _stage_gain_db(x, plan, stage) == pytest.approx(expected_db, abs=0.3)
