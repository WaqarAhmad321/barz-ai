import pytest
from pydantic import ValidationError

from app.dsp.auto import (
    HumMeasure,
    PlosiveMeasure,
    SibilanceMeasure,
    SpectrumBand,
    TakeAnalysis,
    auto_engineer,
)
from app.dsp.models import TimeRange
from app.dsp.presets import MACRO_IDS, PRESETS, STYLE_IDS, default_pan, level_offset_lu
from app.dsp.resolve import resolve_track, style_buses
from app.dsp.timeline import samples_to_ms


def _analysis(**changes: object) -> TakeAnalysis:
    base = TakeAnalysis(
        integrated_lufs=-26.0,
        active_level_dbfs=-24.0,
        noise_floor_dbfs=-70.0,
        snr_db=55.0,
        true_peak_dbtp=-3.0,
        clipped_sample_ratio=0.0,
        crest_factor_db=14.0,
        f0_median_hz=140.0,
        f0_p10_hz=110.0,
        hum=None,
        sibilance=None,
        plosives=PlosiveMeasure(per_minute=0.5),
        breaths=[],
        spectrum_third_octave_db=[],
    )
    return base.model_copy(update=changes)


def _auto(role: str = "main", **changes: object) -> dict[str, dict[str, object]]:
    return auto_engineer(role, PRESETS["clean"], _analysis(**changes)).settings  # type: ignore[arg-type]


def test_presets_list_styles_and_track_presets() -> None:
    assert set(STYLE_IDS) == {"clean", "trap", "drill", "boom_bap", "lofi"}
    assert {"phone_radio", "adlib_hype"} <= set(PRESETS)
    for preset in PRESETS.values():
        assert preset.name
        assert preset.description
        for role in ("main", "double", "adlib"):
            resolved = resolve_track("clean", role, preset.id)  # type: ignore[arg-type]
            assert set(resolved.macros) == set(MACRO_IDS)


def test_macros_at_50_equal_the_baseline() -> None:
    baseline = resolve_track("trap", "main")
    explicit = resolve_track("trap", "main", macros=dict.fromkeys(MACRO_IDS, 50) | {"thicken": 0})
    assert baseline.chain == explicit.chain
    assert baseline.sends == explicit.sends


@pytest.mark.parametrize("macro", MACRO_IDS)
def test_every_macro_step_changes_the_plan(macro: str) -> None:
    previous = None
    for value in range(101):
        resolved = resolve_track("clean", "main", macros={macro: value})  # type: ignore[dict-item]
        current = (resolved.chain, resolved.sends)
        if previous is not None:
            assert current != previous, f"{macro} step {value - 1}->{value} changed nothing"
        previous = current


def test_de_ess_and_space_at_zero_switch_off() -> None:
    resolved = resolve_track("clean", "main", macros={"de_ess": 0, "space": 0})
    assert resolved.chain.de_ess.enabled is False
    assert resolved.sends.reverb_db is None
    assert resolved.sends.delay_db is None


def test_override_beats_macro_beats_auto_beats_preset() -> None:
    spectrum = [
        SpectrumBand(hz=hz, db=db)
        for hz, db in (
            (2500, 30.0),
            (3150, 30.0),
            (4000, 30.0),
            (5000, 30.0),
            (1000, 53.7),
            (800, 56.8),
            (1250, 53.0),
        )
    ]
    auto = auto_engineer("main", PRESETS["clean"], _analysis(spectrum_third_octave_db=spectrum))
    preset_only = resolve_track("clean", "main").chain.eq_tone.presence_db
    with_auto = resolve_track("clean", "main", auto=auto).chain.eq_tone.presence_db
    with_macro = resolve_track(
        "clean", "main", auto=auto, macros={"presence": 60}
    ).chain.eq_tone.presence_db
    overridden = resolve_track(
        "clean",
        "main",
        auto=auto,
        macros={"presence": 75},
        overrides={"eq_tone": {"presence_db": -1.0}},
    ).chain.eq_tone.presence_db
    assert with_auto > preset_only
    assert with_macro == pytest.approx(with_auto + 0.8)
    assert overridden == -1.0


def test_out_of_range_override_is_rejected() -> None:
    with pytest.raises(ValidationError):
        resolve_track("clean", "main", overrides={"de_ess": {"depth_db": 30.0}})
    with pytest.raises(ValueError, match="unknown"):
        resolve_track("clean", "main", overrides={"nope": {"x": 1}})


def test_safety_limiter_cannot_be_bypassed() -> None:
    with pytest.raises(ValueError, match="safety limiter"):
        resolve_track("clean", "main", bypass={"output": True})
    assert resolve_track("clean", "main", bypass={"de_ess": True}).chain.de_ess.enabled is False


def test_role_variants() -> None:
    main = resolve_track("trap", "main")
    double = resolve_track("trap", "double")
    adlib = resolve_track("trap", "adlib")
    assert double.chain.high_pass.cutoff_hz == main.chain.high_pass.cutoff_hz + 60
    assert double.chain.double.enabled
    assert double.chain.double.amount == pytest.approx(0.6)
    assert double.sends.reverb_db == pytest.approx(main.sends.reverb_db + 3)
    assert adlib.chain.high_pass.cutoff_hz == PRESETS["adlib_hype"].high_pass_hz + 40
    assert level_offset_lu("trap", PRESETS["trap"], "double") == pytest.approx(1.0 - 6.0)
    assert adlib.level_offset_lu == pytest.approx(1.0 - 4.0)
    assert [default_pan("double", i, 2) for i in range(2)] == [-60, 60]
    assert default_pan("double", 0, 1) == 0
    assert [default_pan("adlib", i, 3) for i in range(3)] == [-45, 45, -45]


@pytest.mark.parametrize(
    ("snr", "enabled", "amount", "gate"),
    [
        (55.0, False, None, False),
        (50.0, False, None, False),
        (49.9, True, 0.4, False),
        (40.0, True, 0.4, False),
        (35.0, True, 0.6, False),
        (25.0, True, 0.8, False),
        (20.0, True, 0.8, False),
        (19.9, True, 0.85, True),
    ],
)
def test_auto_denoise_by_snr(snr: float, enabled: bool, amount: float | None, gate: bool) -> None:
    settings = _auto(snr_db=snr)
    assert settings["denoise"]["enabled"] is enabled
    if amount is not None:
        assert settings["denoise"]["amount"] == amount
    assert settings.get("gate", {}).get("enabled", False) is (gate or enabled)
    assert (
        "noisy_room"
        in [a.code for a in auto_engineer("main", PRESETS["clean"], _analysis(snr_db=snr)).actions]
    ) is gate


def test_auto_hum_high_pass_and_plosives() -> None:
    assert "hum" not in _auto(hum=HumMeasure(fundamental_hz=50, level_dbfs=-66.0))
    assert _auto(hum=HumMeasure(fundamental_hz=50, level_dbfs=-60.0))["hum"]["fundamental_hz"] == 50
    assert _auto(f0_p10_hz=120.0)["high_pass"]["cutoff_hz"] == pytest.approx(90.0)
    assert _auto(f0_p10_hz=60.0)["high_pass"]["cutoff_hz"] == pytest.approx(70.0)
    assert _auto("double", f0_p10_hz=400.0)["high_pass"]["cutoff_hz"] == pytest.approx(200.0)
    phone = auto_engineer("main", PRESETS["phone_radio"], _analysis(f0_p10_hz=120.0)).settings
    assert "high_pass" not in phone
    for rate, depth in ((0.5, 3.0), (1.0, 6.0), (4.0, 6.0), (4.5, 10.0)):
        assert _auto(plosives=PlosiveMeasure(per_minute=rate))["plosive"]["depth_db"] == depth


def test_auto_de_ess_dynamics_and_breaths() -> None:
    settings = _auto(
        sibilance=SibilanceMeasure(ratio_p95_db=-5.0, peak_hz=6500.0),
        crest_factor_db=22.0,
        breaths=[TimeRange(start_ms=1000, end_ms=1300)],
    )
    assert settings["de_ess"]["threshold_rel_db"] == pytest.approx(-9.0)
    assert settings["de_ess"]["depth_db"] == 10.0
    assert settings["de_ess"]["low_hz"] == pytest.approx(4550.0)
    assert settings["de_ess"]["high_hz"] == pytest.approx(10400.0)
    assert settings["compressor"]["peak_threshold_db"] == pytest.approx(-6.0)
    assert settings["compressor"]["leveler_ratio"] == 3.0
    assert settings["breath"]["depth_db"] == 6.0
    mild = _auto(sibilance=SibilanceMeasure(ratio_p95_db=-12.0, peak_hz=6500.0))
    assert "depth_db" not in mild["de_ess"]


def test_auto_spectrum_rules_and_warnings() -> None:
    reference = {
        160: 56.8,
        200: 60.2,
        250: 60.3,
        315: 59.0,
        400: 62.1,
        500: 62.1,
        630: 60.5,
        800: 56.8,
        1000: 53.7,
        1250: 53.0,
        1600: 52.0,
        2000: 48.7,
        2500: 48.1,
        3150: 46.8,
        4000: 45.6,
    }
    muddy = dict(reference) | {250: 68.3, 315: 67.0, 200: 66.2}
    spectrum = [SpectrumBand(hz=hz, db=db) for hz, db in muddy.items()]
    result = auto_engineer(
        "main",
        PRESETS["clean"],
        _analysis(
            spectrum_third_octave_db=spectrum, clipped_sample_ratio=0.01, active_level_dbfs=-45.0
        ),
    )
    bells = result.settings["eq_corrective"]["bells"]
    assert len(bells) == 1
    assert 200 <= bells[0]["freq_hz"] <= 315
    assert -6.0 <= bells[0]["gain_db"] < -2.0
    codes = [action.code for action in result.actions]
    assert {"eq_mud", "input_clipped", "recorded_too_quiet", "input_gain"} <= set(codes)
    assert len(result.actions) <= 20
    resolved = resolve_track("clean", "main", auto=result)
    assert resolved.chain.eq_corrective.bells[0].gain_db == pytest.approx(bells[0]["gain_db"])


def test_style_buses_follow_the_style() -> None:
    trap = style_buses("trap", 140.0)
    assert trap.reverb.type == "tight"
    assert trap.delay.note == "1/8d"
    assert trap.delay.duck == 60
    assert style_buses("lofi", None).reverb.type == "hall"
    assert samples_to_ms(48) == 1.0


def test_auto_tone_raises_stay_inside_the_plan_bounds() -> None:
    dull = {1000: 53.7, 800: 56.8, 1250: 53.0, 2500: 38.0, 3150: 36.0, 4000: 35.0, 5000: 34.0,
            8000: 30.0, 10000: 28.0, 12500: 25.0, 16000: 22.0}  # fmt: skip
    spectrum = [SpectrumBand(hz=hz, db=db) for hz, db in dull.items()]
    for style in ("trap", "drill"):
        auto = auto_engineer("main", PRESETS[style], _analysis(spectrum_third_octave_db=spectrum))
        tone = resolve_track(style, "main", auto=auto).chain.eq_tone
        assert tone.air_db == 6.0
        assert tone.presence_db <= 6.0


def test_auto_expander_sits_above_the_denoised_floor() -> None:
    settings = _auto(snr_db=35.0, noise_floor_dbfs=-60.0, integrated_lufs=-30.0)
    assert settings["gate"]["enabled"] is True
    assert settings["gate"]["threshold_db"] == pytest.approx(-60.0 + (-20.0 + 30.0) + 2.0)
    assert settings["gate"]["ratio"] == 3.0
