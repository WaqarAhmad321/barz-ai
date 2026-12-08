"""Plan resolution: preset baseline < auto < macro < override, then bypass (spec FR-MIX-09)."""

from collections.abc import Sequence
from dataclasses import dataclass
from typing import Any

from app.dsp.auto import AutoResult
from app.dsp.models import (
    Bell,
    BreathStage,
    Buses,
    ChainPlan,
    ColorStage,
    CompressorStage,
    DeEssStage,
    DelayBus,
    DenoiseStage,
    DoubleStage,
    EqCorrectiveStage,
    EqToneStage,
    GateStage,
    HighPassStage,
    HumStage,
    InputStage,
    MasterPlan,
    MasterTarget,
    OutputStage,
    ParallelStage,
    PlosiveStage,
    ReverbBus,
    Role,
    SaturationStage,
    Sends,
)
from app.dsp.presets import (
    ADLIB_PEAK_RATIO_FACTOR,
    ADLIB_PRESENCE_DELTA_DB,
    DOUBLE_DE_ESS_DELTA_DB,
    DOUBLE_MUD_DELTA_DB,
    DOUBLE_MUD_HZ,
    MACRO_BASELINE,
    MACRO_IDS,
    MUD_Q,
    PRESETS,
    REVERB_SHAPES,
    ROLE_HIGH_PASS_DELTA_HZ,
    ROLE_SEND_DELTA_DB,
    MacroId,
    Preset,
    PresetId,
    StyleId,
    default_preset,
    level_offset_lu,
    macro_defaults,
)

Settings = dict[str, dict[str, Any]]

DEFAULT_BYPASSED_STAGES = ("rider", "multiband")

BASE_DENOISE_AMOUNT = 0.5
MAX_DENOISE_AMOUNT = 0.9
GATE_ON_CLEAN = 75
BASE_GATE_THRESHOLD_DB = -50.0
BASE_GATE_RATIO = 2.0
BASE_PLOSIVE_DEPTH_DB = 6.0
BASE_BREATH_DEPTH_DB = 6.0
BASE_HUM_DEPTH_DB = -30.0
BASE_PEAK_THRESHOLD_DB = -14.0
BASE_PEAK_ATTACK_MS = 2.0
BASE_PEAK_RELEASE_MS = 60.0
BASE_LEVELER_THRESHOLD_DB = -26.0
BASE_LEVELER_ATTACK_MS = 20.0
BASE_LEVELER_RELEASE_MS = 200.0
BASE_PARALLEL_THRESHOLD_DB = -30.0
BASE_WARMTH_HZ = 200.0
BASE_AIR_HZ = 10000.0
BASE_DE_ESS_BAND_HZ = (5000.0, 10000.0)
BASE_DE_ESS_THRESHOLD_DB = -16.0
BASE_DE_ESS_RATIO = 5.0
BASE_DE_ESS_DEPTH_DB = 10.0
OUTPUT_CEILING_DB = -1.0
MAX_PEAK_RATIO = 8.0
NOMINAL_PEAK_LEVEL_DBFS = -10.0
NOMINAL_BODY_LEVEL_DBFS = -18.0
PEAK_MAKEUP_SHARE = 0.8
LEVELER_MAKEUP_SHARE = 1.0
MAX_MAKEUP_DB = 18.0

PRESENCE_MACRO_DB = 4.0
WARMTH_MACRO_DB = 3.0
WARMTH_DRIVE_MACRO_DB = 6.0
AIR_MACRO_DB = 4.0
DE_ESS_THRESHOLD_MACRO_DB = 6.0
DE_ESS_DEPTH_MACRO_DB = 5.0
SPACE_MACRO_DB = 15.0
PUNCH_THRESHOLD_MACRO_DB = 5.0
PUNCH_BLEND_MACRO_DB = 10.0

DEFAULT_REVERB_TONE_HZ = 8000.0
DEFAULT_DELAY_MS = 250.0
DEFAULT_DELAY_FEEDBACK = 0.3
DEFAULT_DELAY_TONE_HZ = 6000.0
DEFAULT_VOCAL_GLUE = 50.0

MASTER_TARGETS: dict[MasterTarget, tuple[float, float]] = {
    "streaming": (-14.0, -1.0),
    "apple": (-16.0, -1.0),
    "loud": (-11.0, -2.0),
    "club": (-9.0, -2.0),
}
DEFAULT_MASTER_GLUE = 30.0
DEFAULT_MONO_BASS_HZ = 120


@dataclass(frozen=True)
class ResolvedTrack:
    chain: ChainPlan
    sends: Sends
    level_offset_lu: float
    macros: dict[MacroId, int]


def _clamp(value: float, low: float, high: float) -> float:
    return float(min(max(value, low), high))


def compressor_makeup_db(stage: CompressorStage) -> float:
    """Makeup that restores a -20 LUFS vocal after both compressors (JUCE's has none)."""
    peak = max(0.0, NOMINAL_PEAK_LEVEL_DBFS - stage.peak_threshold_db) * (1 - 1 / stage.peak_ratio)
    body = max(0.0, NOMINAL_BODY_LEVEL_DBFS - stage.leveler_threshold_db) * (
        1 - 1 / stage.leveler_ratio
    )
    return _clamp(PEAK_MAKEUP_SHARE * peak + LEVELER_MAKEUP_SHARE * body, 0.0, MAX_MAKEUP_DB)


def baseline_plan(preset: Preset, role: Role) -> ChainPlan:
    high_pass = min(preset.high_pass_hz + ROLE_HIGH_PASS_DELTA_HZ[role], 600.0)
    peak_ratio = preset.peak_ratio * (ADLIB_PEAK_RATIO_FACTOR if role == "adlib" else 1.0)
    presence = preset.presence_db + (ADLIB_PRESENCE_DELTA_DB if role == "adlib" else 0.0)
    de_ess_threshold = BASE_DE_ESS_THRESHOLD_DB + (
        DOUBLE_DE_ESS_DELTA_DB if role == "double" else 0.0
    )
    bells = (
        [Bell(freq_hz=DOUBLE_MUD_HZ, gain_db=DOUBLE_MUD_DELTA_DB, q=MUD_Q)]
        if role == "double"
        else []
    )
    compressor = CompressorStage(
        enabled=True,
        peak_threshold_db=BASE_PEAK_THRESHOLD_DB,
        peak_ratio=min(peak_ratio, MAX_PEAK_RATIO),
        peak_attack_ms=BASE_PEAK_ATTACK_MS,
        peak_release_ms=BASE_PEAK_RELEASE_MS,
        leveler_threshold_db=BASE_LEVELER_THRESHOLD_DB,
        leveler_ratio=preset.leveler_ratio,
        leveler_attack_ms=BASE_LEVELER_ATTACK_MS,
        leveler_release_ms=BASE_LEVELER_RELEASE_MS,
        makeup_db=0.0,
    )
    return ChainPlan(
        input=InputStage(trim_db=0.0),
        hum=HumStage(enabled=False, fundamental_hz=50, depth_db=BASE_HUM_DEPTH_DB),
        denoise=DenoiseStage(enabled=True, amount=BASE_DENOISE_AMOUNT),
        high_pass=HighPassStage(enabled=True, cutoff_hz=high_pass),
        plosive=PlosiveStage(enabled=True, depth_db=BASE_PLOSIVE_DEPTH_DB),
        breath=BreathStage(enabled=False, depth_db=BASE_BREATH_DEPTH_DB, regions=[]),
        gate=GateStage(enabled=False, threshold_db=BASE_GATE_THRESHOLD_DB, ratio=BASE_GATE_RATIO),
        eq_corrective=EqCorrectiveStage(enabled=True, bells=bells),
        compressor=compressor,
        parallel=ParallelStage(
            enabled=True, threshold_db=BASE_PARALLEL_THRESHOLD_DB, blend_db=preset.parallel_blend_db
        ),
        eq_tone=EqToneStage(
            enabled=True,
            warmth_hz=BASE_WARMTH_HZ,
            warmth_db=preset.warmth_db,
            presence_hz=preset.presence_hz,
            presence_db=presence,
            air_hz=BASE_AIR_HZ,
            air_db=preset.air_db,
        ),
        de_ess=DeEssStage(
            enabled=True,
            low_hz=BASE_DE_ESS_BAND_HZ[0],
            high_hz=BASE_DE_ESS_BAND_HZ[1],
            threshold_rel_db=de_ess_threshold,
            ratio=BASE_DE_ESS_RATIO,
            depth_db=BASE_DE_ESS_DEPTH_DB,
        ),
        color=ColorStage(
            enabled=preset.low_pass_hz is not None or preset.bit_depth is not None,
            low_pass_hz=preset.low_pass_hz,
            bit_depth=preset.bit_depth,
        ),
        saturation=SaturationStage(
            enabled=True, drive_db=preset.drive_db, bias=preset.bias, mix=preset.saturation_mix
        ),
        double=DoubleStage(enabled=False, amount=0.0),
        output=OutputStage(ceiling_db=OUTPUT_CEILING_DB),
    )


def baseline_sends(preset: Preset, role: Role) -> Sends:
    delta = ROLE_SEND_DELTA_DB[role]

    def send(level: float | None) -> float | None:
        return None if level is None else _clamp(level + delta, -60.0, 0.0)

    return Sends(reverb_db=send(preset.reverb_send_db), delay_db=send(preset.delay_send_db))


def apply_settings(plan: ChainPlan, settings: Settings) -> ChainPlan:
    """Merges stage → param → value into the plan, validated against the plan's bounds."""
    data = plan.model_dump()
    for stage, params in settings.items():
        if stage not in data:
            raise ValueError(f"unknown stage '{stage}'")
        for param, value in params.items():
            if param not in data[stage]:
                raise ValueError(f"unknown parameter '{stage}.{param}'")
            data[stage][param] = value
    return ChainPlan.model_validate(data)


def _macro_delta(value: int) -> float:
    return (value - MACRO_BASELINE) / MACRO_BASELINE


def _clean(plan: ChainPlan, value: int) -> Settings:
    base = plan.denoise.amount
    if value <= MACRO_BASELINE:
        amount = base * value / MACRO_BASELINE
    else:
        amount = base + (MAX_DENOISE_AMOUNT - base) * _macro_delta(value)
    settings: Settings = {
        "denoise": {
            "amount": _clamp(amount, 0.0, MAX_DENOISE_AMOUNT),
            "enabled": plan.denoise.enabled or value > MACRO_BASELINE,
        }
    }
    if value >= GATE_ON_CLEAN:
        settings["gate"] = {"enabled": True}
    return settings


def _tone_macros(plan: ChainPlan, macros: dict[MacroId, int]) -> Settings:
    tone = plan.eq_tone
    presence = _macro_delta(macros["presence"])
    warmth = _macro_delta(macros["warmth"])
    air = _macro_delta(macros["air"])
    return {
        "eq_tone": {
            "presence_db": _clamp(tone.presence_db + PRESENCE_MACRO_DB * presence, -6.0, 6.0),
            "warmth_db": _clamp(tone.warmth_db + WARMTH_MACRO_DB * warmth, -6.0, 6.0),
            "air_db": _clamp(tone.air_db + AIR_MACRO_DB * air, -6.0, 6.0),
        },
        "saturation": {
            "drive_db": _clamp(plan.saturation.drive_db + WARMTH_DRIVE_MACRO_DB * warmth, 0.0, 18.0)
        },
    }


def _de_ess_macro(plan: ChainPlan, value: int) -> Settings:
    if value == 0:
        return {"de_ess": {"enabled": False}}
    delta = _macro_delta(value)
    threshold = plan.de_ess.threshold_rel_db - DE_ESS_THRESHOLD_MACRO_DB * delta
    return {
        "de_ess": {
            "threshold_rel_db": _clamp(threshold, -30.0, 0.0),
            "depth_db": _clamp(plan.de_ess.depth_db + DE_ESS_DEPTH_MACRO_DB * delta, 0.0, 14.0),
        }
    }


def _punch(plan: ChainPlan, value: int) -> Settings:
    delta = _macro_delta(value)
    threshold = plan.compressor.peak_threshold_db - PUNCH_THRESHOLD_MACRO_DB * delta
    blend = plan.parallel.blend_db + PUNCH_BLEND_MACRO_DB * delta
    return {
        "compressor": {"peak_threshold_db": _clamp(threshold, -40.0, 0.0)},
        "parallel": {"blend_db": _clamp(blend, -40.0, -3.0)},
    }


def _space(sends: Sends, value: int) -> Sends:
    if value == 0:
        return Sends(reverb_db=None, delay_db=None)
    delta = SPACE_MACRO_DB * _macro_delta(value)

    def moved(level: float | None) -> float | None:
        return None if level is None else _clamp(level + delta, -60.0, 0.0)

    return Sends(reverb_db=moved(sends.reverb_db), delay_db=moved(sends.delay_db))


def apply_macros(
    plan: ChainPlan, sends: Sends, macros: dict[MacroId, int]
) -> tuple[ChainPlan, Sends]:
    for settings in (
        _clean(plan, macros["clean"]),
        _tone_macros(plan, macros),
        _de_ess_macro(plan, macros["de_ess"]),
        _punch(plan, macros["punch"]),
        {"double": {"enabled": macros["thicken"] > 0, "amount": macros["thicken"] / 100.0}},
    ):
        plan = apply_settings(plan, settings)
    return plan, _space(sends, macros["space"])


def resolve_track(
    style: StyleId,
    role: Role,
    preset_id: PresetId | None = None,
    auto: AutoResult | None = None,
    macros: dict[MacroId, int] | None = None,
    overrides: Settings | None = None,
    bypass: dict[str, bool] | None = None,
    stage_order: Sequence[str] | None = None,
) -> ResolvedTrack:
    preset = PRESETS[preset_id or default_preset(style, role)]
    plan = baseline_plan(preset, role)
    if auto is not None:
        plan = apply_settings(plan, auto.settings)
    effective = {**macro_defaults(preset, role), **(macros or {})}
    unknown = set(effective) - set(MACRO_IDS)
    if unknown:
        raise ValueError(f"unknown macros: {sorted(unknown)}")
    plan, sends = apply_macros(plan, baseline_sends(preset, role), effective)
    plan = apply_settings(
        plan, {"compressor": {"makeup_db": compressor_makeup_db(plan.compressor)}}
    )
    if overrides:
        plan = apply_settings(plan, overrides)
    if stage_order is not None:
        plan = ChainPlan.model_validate({**plan.model_dump(), "stage_order": list(stage_order)})
    plan = apply_bypass(plan, bypass or {})
    return ResolvedTrack(plan, sends, level_offset_lu(style, preset, role), effective)


def apply_bypass(plan: ChainPlan, bypass: dict[str, bool]) -> ChainPlan:
    """true turns a stage off; false turns on a stage that is bypassed until asked for."""
    for stage, off in bypass.items():
        if stage == "output":
            raise ValueError("the safety limiter can't be bypassed; change its ceiling instead")
        if off:
            plan = apply_settings(plan, {stage: {"enabled": False}})
        elif stage in DEFAULT_BYPASSED_STAGES:
            plan = apply_settings(plan, {stage: {"enabled": True}})
    return plan


def style_buses(style: StyleId, bpm: float | None) -> Buses:
    preset = PRESETS[style]
    reverb_type = preset.reverb_type or "room"
    size, damping, predelay_ms = REVERB_SHAPES[reverb_type]
    return Buses(
        vocal_glue=DEFAULT_VOCAL_GLUE,
        reverb=ReverbBus(
            type=reverb_type,
            predelay_ms=predelay_ms,
            size=size,
            damping=damping,
            tone_hz=DEFAULT_REVERB_TONE_HZ,
        ),
        delay=DelayBus(
            note=preset.delay_note,
            ms=DEFAULT_DELAY_MS,
            bpm=bpm,
            feedback=DEFAULT_DELAY_FEEDBACK,
            tone_hz=DEFAULT_DELAY_TONE_HZ,
            wide=True,
            duck=preset.delay_duck,
        ),
    )


def master_plan(target: MasterTarget = "streaming", output_rate: int = 44100) -> MasterPlan:
    lufs, ceiling = MASTER_TARGETS.get(target, MASTER_TARGETS["streaming"])
    return MasterPlan(
        target=target,
        target_lufs=lufs,
        ceiling_dbtp=ceiling,
        tilt_db=0.0,
        low_db=0.0,
        air_db=0.0,
        glue=DEFAULT_MASTER_GLUE,
        width=0.0,
        mono_bass_hz=DEFAULT_MONO_BASS_HZ,
        clipper="auto",
        output_rate=output_rate,
    )


def target_levels(
    target: MasterTarget, target_lufs: float | None, ceiling_dbtp: float | None
) -> tuple[float, float]:
    """A named target's loudness and ceiling; a custom target brings its own."""
    if target != "custom":
        return MASTER_TARGETS[target]
    if target_lufs is None or ceiling_dbtp is None:
        raise ValueError("a custom target needs target_lufs and ceiling_dbtp")
    return target_lufs, ceiling_dbtp
