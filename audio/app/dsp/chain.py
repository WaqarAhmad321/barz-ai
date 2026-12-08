"""The vocal enhancement chain: conformed mono take in, stem out, stages in spec order."""

from collections.abc import Callable
from dataclasses import dataclass, replace

import numpy as np
from pedalboard import (
    Bitcrush,
    BrickwallLimiter,
    Chain,
    Compressor,
    Gain,
    HighShelfFilter,
    LowpassFilter,
    Mix,
    NoiseGate,
    PeakFilter,
    Plugin,
)

from app.dsp.denoise import NoiseProfile, denoise_window, find_quiet_frames, frames_level_db
from app.dsp.double import double
from app.dsp.dynamic_band import (
    Ballistics,
    DynamicBandSettings,
    Neighbours,
    dynamic_band,
    multiband_compress,
)
from app.dsp.filters import (
    NYQUIST_FRACTION_LIMIT,
    Audio,
    Band,
    db_to_gain,
    highpass,
    run_plugins,
)
from app.dsp.meters import frame_power, integrated_lufs, power_db
from app.dsp.models import Action, BreathStage, ChainPlan, ReorderableStage, StageReport
from app.dsp.range import RenderWindow
from app.dsp.rider import ride, take_active_level_db
from app.dsp.saturation import saturate
from app.dsp.timeline import SESSION_RATE_HZ, ms_to_samples

INPUT_TARGET_LUFS = -20.0
INPUT_GAIN_LIMIT_DB = 30.0
HUM_Q = 30.0
HUM_HARMONICS = 4
HIGH_PASS_ORDER = 4
BREATH_FADE_MS = 15.0
GATE_ATTACK_MS = 1.0
GATE_RELEASE_MS = 120.0
PARALLEL_RATIO = 10.0
PARALLEL_ATTACK_MS = 1.0
PARALLEL_RELEASE_MS = 100.0
WARMTH_Q = 0.8
PRESENCE_Q = 1.0
AIR_Q = 0.707
COLOR_LOWPASS_STAGES = 2
LIMITER_RELEASE_MS = 50.0
LIMITER_LOOKAHEAD_MS = 5.0
REDUCTION_FRAME_SAMPLES = 1024
REDUCTION_ACTIVE_RANGE_DB = 40.0
REDUCTION_FLOOR_DB = -70.0
REPORT_DECIMALS = 2

PLOSIVE_BAND = Band(high_hz=160.0)
PLOSIVE_REFERENCE_BAND = Band(200.0, 2000.0)
PLOSIVE_DETECTOR = DynamicBandSettings(
    band=PLOSIVE_BAND,
    detector_band=PLOSIVE_BAND,
    detector=Ballistics(attack_ms=0.5, release_ms=20.0),
    reference=Ballistics(attack_ms=5.0, release_ms=20.0),
    reference_band=PLOSIVE_REFERENCE_BAND,
    neighbours=Neighbours(gap_ms=40.0, span_ms=100.0),
    threshold_db=4.0,
    ratio=20.0,
    depth_db=0.0,
)
DE_ESS_DETECTOR = Ballistics(attack_ms=1.0, release_ms=60.0)
DE_ESS_REFERENCE = Ballistics(attack_ms=5.0, release_ms=120.0)


@dataclass(frozen=True)
class TakeContext:
    """Whole-take values: every render of a take, full or range, shares them."""

    input_gain_db: float
    pre_denoise: Audio
    profile: NoiseProfile


@dataclass(frozen=True)
class PreparedWindow:
    """The window after input gain, hum and denoise, with the whole take's active level (only
    when the rider needs it)."""

    input_gain_db: float
    audio: Audio
    take_active_db: float | None


@dataclass(frozen=True)
class ChainResult:
    audio: Audio
    window: RenderWindow
    input_gain_db: float
    stage_report: list[StageReport]
    actions: list[Action]


def _round(value: float | None) -> float | None:
    return None if value is None else round(float(value), REPORT_DECIMALS)


def input_gain_db(take: Audio, trim_db: float) -> float:
    loudness = integrated_lufs(take, SESSION_RATE_HZ)
    if loudness is None:
        return trim_db
    normalise = float(
        np.clip(INPUT_TARGET_LUFS - loudness, -INPUT_GAIN_LIMIT_DB, INPUT_GAIN_LIMIT_DB)
    )
    return normalise + trim_db


def hum_notches(fundamental_hz: float, depth_db: float) -> list[Plugin]:
    limit = NYQUIST_FRACTION_LIMIT * SESSION_RATE_HZ
    harmonics = (fundamental_hz * k for k in range(1, HUM_HARMONICS + 1))
    return [PeakFilter(f, depth_db, HUM_Q) for f in harmonics if f < limit]


def prepare_take(take: Audio, plan: ChainPlan) -> TakeContext:
    gain_db = input_gain_db(take, plan.input.trim_db)
    signal = take * db_to_gain(gain_db)
    if plan.hum.enabled:
        signal = run_plugins(
            signal, SESSION_RATE_HZ, hum_notches(plan.hum.fundamental_hz, plan.hum.depth_db)
        )
    return TakeContext(gain_db, signal, find_quiet_frames(signal, SESSION_RATE_HZ))


def reduction_power(x: Audio) -> Audio:
    return frame_power(x, REDUCTION_FRAME_SAMPLES)


def measured_reduction(before: Audio, after: Audio) -> tuple[float, float]:
    """Average and maximum level drop over active frames, measured from the audio itself."""
    return reduction_between(reduction_power(before), reduction_power(after))


def reduction_between(power_before: Audio, power_after: Audio) -> tuple[float, float]:
    level = power_db(power_before)
    if power_before.size == 0 or not np.any(power_before > 0):
        return 0.0, 0.0
    active = (level >= level.max() - REDUCTION_ACTIVE_RANGE_DB) & (level > REDUCTION_FLOOR_DB)
    if not np.any(active):
        return 0.0, 0.0
    drop = np.maximum(level[active] - power_db(power_after[active]), 0.0)
    return float(drop.mean()), float(drop.max())


def breath_gain(stage: BreathStage, window_start: int, length: int) -> Audio:
    gain = np.ones(length)
    floor = db_to_gain(-stage.depth_db)
    fade = ms_to_samples(BREATH_FADE_MS)
    for region in stage.regions:
        start = ms_to_samples(region.start_ms) - window_start
        end = ms_to_samples(region.end_ms) - window_start
        lo, hi = max(start, 0), min(end, length)
        if hi <= lo:
            continue
        span = end - start
        ramp = max(1, min(fade, span // 2))
        position = np.arange(lo - start, hi - start)
        distance = np.minimum(position, span - 1 - position)
        shape = np.where(distance < ramp, 0.5 - 0.5 * np.cos(np.pi * distance / ramp), 1.0)
        gain[lo:hi] = np.minimum(gain[lo:hi], 1.0 - (1.0 - floor) * shape)
    return gain


class _Report:
    def __init__(self) -> None:
        self.entries: list[StageReport] = []

    def skipped(self, stage: str) -> None:
        self.entries.append(StageReport(stage=stage, applied=False))

    def reduction(self, stage: str, before: Audio, after: Audio) -> None:
        average, maximum = measured_reduction(before, after)
        self.entries.append(
            StageReport(
                stage=stage,
                applied=True,
                reduction_avg_db=_round(average),
                reduction_max_db=_round(maximum),
            )
        )

    def add(self, entry: StageReport) -> None:
        self.entries.append(entry)


def _dynamics(x: Audio, plan: ChainPlan, report: _Report) -> Audio:
    stage = plan.compressor
    peak = Compressor(
        stage.peak_threshold_db, stage.peak_ratio, stage.peak_attack_ms, stage.peak_release_ms
    )
    leveler = Compressor(
        stage.leveler_threshold_db,
        stage.leveler_ratio,
        stage.leveler_attack_ms,
        stage.leveler_release_ms,
    )
    compressed = run_plugins(x, SESSION_RATE_HZ, [peak, leveler])
    average, maximum = measured_reduction(x, compressed)
    report.add(
        StageReport(
            stage="compressor",
            applied=True,
            gain_db=_round(stage.makeup_db),
            reduction_avg_db=_round(average),
            reduction_max_db=_round(maximum),
        )
    )
    compressed *= db_to_gain(stage.makeup_db)
    return compressed


def _parallel(x: Audio, plan: ChainPlan) -> Audio:
    stage = plan.parallel
    squashed = Chain(
        [
            Compressor(stage.threshold_db, PARALLEL_RATIO, PARALLEL_ATTACK_MS, PARALLEL_RELEASE_MS),
            Gain(stage.blend_db),
        ]
    )
    return run_plugins(x, SESSION_RATE_HZ, [Mix([Gain(0.0), squashed])])


def _tone(plan: ChainPlan) -> list[Plugin]:
    stage = plan.eq_tone
    return [
        PeakFilter(stage.warmth_hz, stage.warmth_db, WARMTH_Q),
        PeakFilter(stage.presence_hz, stage.presence_db, PRESENCE_Q),
        HighShelfFilter(stage.air_hz, stage.air_db, AIR_Q),
    ]


def _color(plan: ChainPlan) -> list[Plugin]:
    stage = plan.color
    plugins: list[Plugin] = []
    if stage.low_pass_hz is not None:
        plugins.extend(LowpassFilter(stage.low_pass_hz) for _ in range(COLOR_LOWPASS_STAGES))
    if stage.bit_depth is not None:
        plugins.append(Bitcrush(stage.bit_depth))
    return plugins


def _de_ess(x: Audio, plan: ChainPlan) -> tuple[Audio, float, float]:
    stage = plan.de_ess
    band = Band(stage.low_hz, stage.high_hz)
    settings = DynamicBandSettings(
        band=band,
        detector_band=band,
        detector=DE_ESS_DETECTOR,
        reference=DE_ESS_REFERENCE,
        threshold_db=stage.threshold_rel_db,
        ratio=stage.ratio,
        depth_db=stage.depth_db,
    )
    result = dynamic_band(x, SESSION_RATE_HZ, settings)
    return result.audio, result.mean_reduction_db, result.max_reduction_db


def _input_and_denoise(
    take: Audio,
    plan: ChainPlan,
    window: RenderWindow,
    report: _Report,
    actions: list[Action],
) -> PreparedWindow:
    """Input gain, hum and denoise; the whole-take context is dropped once the window is out."""
    context = prepare_take(take, plan)
    active_db = take_active_level_db(context.pre_denoise) if plan.rider.enabled else None
    gain_db, audio = _denoise(context, plan, window, report, actions)
    return PreparedWindow(gain_db, audio, active_db)


def _denoise(
    context: TakeContext,
    plan: ChainPlan,
    window: RenderWindow,
    report: _Report,
    actions: list[Action],
) -> tuple[float, Audio]:
    report.add(StageReport(stage="input", applied=True, gain_db=_round(context.input_gain_db)))
    if plan.hum.enabled:
        report.add(StageReport(stage="hum", applied=True, gain_db=_round(plan.hum.depth_db)))
    else:
        report.skipped("hum")
    if not plan.denoise.enabled or plan.denoise.amount <= 0:
        report.skipped("denoise")
        return context.input_gain_db, window.cut(context.pre_denoise)
    source, profile = context.pre_denoise, context.profile
    denoised = denoise_window(
        source,
        SESSION_RATE_HZ,
        plan.denoise.amount,
        profile,
        window.window_start,
        window.window_end,
    )
    if not profile.stationary:
        actions.append(
            Action(
                code="denoise_fallback",
                measured=round(profile.quiet_s, 3),
                unit="s",
                setting="denoise.amount",
                value=round(plan.denoise.amount * 0.7, 3),
            )
        )
    in_window = source[window.window_start : window.window_end]
    report.add(
        StageReport(
            stage="denoise",
            applied=True,
            noise_floor_before_dbfs=frames_level_db(in_window, profile.frames, window.window_start),
            noise_floor_after_dbfs=frames_level_db(denoised, profile.frames, window.window_start),
            mode="stationary" if profile.stationary else "fallback",
        )
    )
    return context.input_gain_db, denoised


def _high_pass(x: Audio, plan: ChainPlan, window: RenderWindow, report: _Report) -> Audio:
    if not plan.high_pass.enabled:
        report.skipped("high_pass")
        return x
    report.add(StageReport(stage="high_pass", applied=True))
    return highpass(x, plan.high_pass.cutoff_hz, SESSION_RATE_HZ, HIGH_PASS_ORDER)


def _plosive(x: Audio, plan: ChainPlan, window: RenderWindow, report: _Report) -> Audio:
    if not plan.plosive.enabled or plan.plosive.depth_db <= 0:
        report.skipped("plosive")
        return x
    result = dynamic_band(
        x, SESSION_RATE_HZ, replace(PLOSIVE_DETECTOR, depth_db=plan.plosive.depth_db)
    )
    report.add(
        StageReport(
            stage="plosive",
            applied=True,
            reduction_avg_db=_round(result.mean_reduction_db),
            reduction_max_db=_round(result.max_reduction_db),
        )
    )
    return result.audio


def _breath(x: Audio, plan: ChainPlan, window: RenderWindow, report: _Report) -> Audio:
    if not plan.breath.enabled or plan.breath.depth_db <= 0 or not plan.breath.regions:
        report.skipped("breath")
        return x
    shaped = x * breath_gain(plan.breath, window.window_start, x.shape[-1])
    report.reduction("breath", x, shaped)
    return shaped


def _gate(x: Audio, plan: ChainPlan, window: RenderWindow, report: _Report) -> Audio:
    if not plan.gate.enabled or plan.gate.ratio <= 1:
        report.skipped("gate")
        return x
    gate = NoiseGate(plan.gate.threshold_db, plan.gate.ratio, GATE_ATTACK_MS, GATE_RELEASE_MS)
    gated = run_plugins(x, SESSION_RATE_HZ, [gate])
    report.reduction("gate", x, gated)
    return gated


def _eq_corrective(x: Audio, plan: ChainPlan, window: RenderWindow, report: _Report) -> Audio:
    bells = plan.eq_corrective.bells
    if not plan.eq_corrective.enabled or not bells:
        report.skipped("eq_corrective")
        return x
    report.add(StageReport(stage="eq_corrective", applied=True))
    return run_plugins(x, SESSION_RATE_HZ, [PeakFilter(b.freq_hz, b.gain_db, b.q) for b in bells])


def _rider(x: Audio, plan: ChainPlan, take_active_db: float | None, report: _Report) -> Audio:
    stage = plan.rider
    if not stage.enabled or stage.range_db <= 0 or take_active_db is None:
        report.skipped("rider")
        return x
    target_db = take_active_db + stage.target_offset_db
    result = ride(x, SESSION_RATE_HZ, target_db, stage.range_db, stage.speed_ms)
    report.add(
        StageReport(
            stage="rider",
            applied=True,
            gain_db=_round(result.max_boost_db),
            reduction_max_db=_round(result.max_cut_db),
        )
    )
    return result.audio


def _multiband(x: Audio, plan: ChainPlan, window: RenderWindow, report: _Report) -> Audio:
    stage = plan.multiband
    if not stage.enabled or stage.ratio <= 1:
        report.skipped("multiband")
        return x
    result = multiband_compress(
        x,
        SESSION_RATE_HZ,
        (stage.low_hz, stage.high_hz),
        (stage.low_threshold_db, stage.mid_threshold_db, stage.high_threshold_db),
        stage.ratio,
    )
    report.add(
        StageReport(
            stage="multiband",
            applied=True,
            reduction_avg_db=_round(result.mean_reduction_db),
            reduction_max_db=_round(result.max_reduction_db),
        )
    )
    return result.audio


def _compressor(x: Audio, plan: ChainPlan, window: RenderWindow, report: _Report) -> Audio:
    if not plan.compressor.enabled:
        report.skipped("compressor")
        return x
    return _dynamics(x, plan, report)


def _parallel_stage(x: Audio, plan: ChainPlan, window: RenderWindow, report: _Report) -> Audio:
    if not plan.parallel.enabled:
        report.skipped("parallel")
        return x
    report.add(StageReport(stage="parallel", applied=True, gain_db=_round(plan.parallel.blend_db)))
    return _parallel(x, plan)


def _eq_tone(x: Audio, plan: ChainPlan, window: RenderWindow, report: _Report) -> Audio:
    if not plan.eq_tone.enabled:
        report.skipped("eq_tone")
        return x
    report.add(StageReport(stage="eq_tone", applied=True))
    return run_plugins(x, SESSION_RATE_HZ, _tone(plan))


def _de_ess_stage(x: Audio, plan: ChainPlan, window: RenderWindow, report: _Report) -> Audio:
    if not plan.de_ess.enabled or plan.de_ess.depth_db <= 0 or plan.de_ess.ratio <= 1:
        report.skipped("de_ess")
        return x
    x, average, maximum = _de_ess(x, plan)
    report.add(
        StageReport(
            stage="de_ess",
            applied=True,
            reduction_avg_db=_round(average),
            reduction_max_db=_round(maximum),
        )
    )
    return x


def _color_stage(x: Audio, plan: ChainPlan, window: RenderWindow, report: _Report) -> Audio:
    color = _color(plan)
    if not plan.color.enabled or not color:
        report.skipped("color")
        return x
    report.add(StageReport(stage="color", applied=True))
    return run_plugins(x, SESSION_RATE_HZ, color)


def _saturation(x: Audio, plan: ChainPlan, window: RenderWindow, report: _Report) -> Audio:
    stage = plan.saturation
    if not stage.enabled or stage.mix <= 0:
        report.skipped("saturation")
        return x
    report.add(StageReport(stage="saturation", applied=True, gain_db=_round(stage.drive_db)))
    return saturate(x, SESSION_RATE_HZ, stage.drive_db, stage.bias, stage.mix)


def _double(x: Audio, plan: ChainPlan, window: RenderWindow, report: _Report) -> Audio:
    if not plan.double.enabled or plan.double.amount <= 0:
        report.skipped("double")
        return x
    report.add(StageReport(stage="double", applied=True))
    return double(x, SESSION_RATE_HZ, plan.double.amount, window.window_start)


Stage = Callable[[Audio, ChainPlan, RenderWindow, _Report], Audio]
CLEANUP_STAGES: tuple[Stage, ...] = (_high_pass, _plosive, _breath, _gate)
ORDERED_STAGES: dict[ReorderableStage, Stage] = {
    "eq_corrective": _eq_corrective,
    "compressor": _compressor,
    "multiband": _multiband,
    "parallel": _parallel_stage,
    "eq_tone": _eq_tone,
    "de_ess": _de_ess_stage,
    "color": _color_stage,
    "saturation": _saturation,
}


def safety_limit(x: Audio, ceiling_db: float, rate_hz: int = SESSION_RATE_HZ) -> Audio:
    """BrickwallLimiter in float32, then an exact clamp at the largest float32 not above the
    ceiling, which only removes the limiter's rounding overshoot."""
    limiter = BrickwallLimiter(
        ceiling_db=ceiling_db, release_ms=LIMITER_RELEASE_MS, lookahead_ms=LIMITER_LOOKAHEAD_MS
    )
    ceiling = np.float32(db_to_gain(ceiling_db))
    if ceiling > db_to_gain(ceiling_db):
        ceiling = np.nextafter(ceiling, np.float32(0.0))
    limited = run_plugins(np.asarray(np.atleast_2d(x), dtype=np.float32), rate_hz, [limiter])
    return np.clip(limited, -ceiling, ceiling, out=limited)


def render_chain(take: Audio, plan: ChainPlan, window: RenderWindow) -> ChainResult:
    """take is the conformed mono 48 kHz take, full length; the window selects what to render.

    The clean-up stages and the rider run first, then the tone and dynamics stages in the
    plan's stage_order, then the doubler, with one working signal, so only a stage's input and
    output are alive at once; the stem comes out of the safety limiter as float32.
    """
    report = _Report()
    actions: list[Action] = []
    prepared = _input_and_denoise(take, plan, window, report, actions)
    gain_db, x = prepared.input_gain_db, prepared.audio
    for stage in CLEANUP_STAGES:
        x = stage(x, plan, window, report)
    x = _rider(x, plan, prepared.take_active_db, report)
    del prepared
    for name in plan.stage_order:
        x = ORDERED_STAGES[name](x, plan, window, report)
    x = _double(x, plan, window, report)
    limited = safety_limit(x, plan.output.ceiling_db)
    average, maximum = measured_reduction(x, limited)
    del x
    report.add(
        StageReport(
            stage="output",
            applied=True,
            gain_db=_round(plan.output.ceiling_db),
            reduction_avg_db=_round(average),
            reduction_max_db=_round(maximum),
        )
    )
    return ChainResult(window.trim(limited), window, gain_db, report.entries, actions)


def render_bypass(take: Audio, window: RenderWindow) -> Audio:
    return window.trim(window.cut(np.atleast_2d(take)))
