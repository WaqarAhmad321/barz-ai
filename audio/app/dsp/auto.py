"""Auto engineer: settings and recorded actions from a take's analysis (spec §6.4)."""

from dataclasses import dataclass
from typing import Annotated, Literal

import numpy as np
from pydantic import Field

from app.dsp.models import MAX_BREATHS, Action, DspModel, Role, TimeRange
from app.dsp.presets import (
    DOUBLE_DE_ESS_DELTA_DB,
    DOUBLE_MUD_DELTA_DB,
    MUD_Q,
    ROLE_HIGH_PASS_DELTA_HZ,
    Preset,
)

INPUT_TARGET_LUFS = -20.0
INPUT_GAIN_LIMIT_DB = 30.0
HUM_MIN_LEVEL_DBFS = -65.0
HIGH_PASS_F0_FACTOR = 0.75
HIGH_PASS_RANGE_HZ = (70.0, 140.0)
BREATH_DEPTH_DB = 6.0
EXCESS_TRIGGER_DB = 2.0
EXCESS_CUT_FACTOR = 0.7
MAX_BELL_CUT_DB = 6.0
HARSH_Q = 2.0
PRESENCE_RAISE_MAX_DB = 3.0
AIR_RAISE_MAX_DB = 4.0
TONE_GAIN_MAX_DB = 6.0
SIBILANCE_THRESHOLD_OFFSET_DB = -4.0
HARSH_SIBILANCE_RATIO_DB = -6.0
HARSH_SIBILANCE_DEPTH_DB = 10.0
DE_ESS_BAND_FACTORS = (0.7, 1.6)
DE_ESS_LOW_RANGE_HZ = (3500.0, 8000.0)
DE_ESS_HIGH_RANGE_HZ = (6000.0, 12000.0)
DE_ESS_MIN_WIDTH_HZ = 1000.0
CREST_REFERENCE_DB = 8.0
PEAK_THRESHOLD_BASE_DB = -20.0
PEAK_THRESHOLD_RANGE_DB = (-30.0, -6.0)
HIGH_CREST_DB = 20.0
HIGH_CREST_LEVELER_RATIO = 3.0
CLIPPED_RATIO_LIMIT = 0.0005
QUIET_ACTIVE_LEVEL_DBFS = -40.0
MAX_ACTIONS = 20

SNR_DENOISE_STEPS: tuple[tuple[float, float], ...] = ((40.0, 0.4), (30.0, 0.6), (20.0, 0.8))
SNR_OFF_DB = 50.0
SNR_NOISY_DB = 20.0
NOISY_DENOISE_AMOUNT = 0.85
EXPANDER_ABOVE_FLOOR_DB = 2.0
EXPANDER_RATIO = 3.0
EXPANDER_THRESHOLD_RANGE_DB = (-80.0, -20.0)
PLOSIVE_RARE_PER_MINUTE = 1.0
PLOSIVE_FREQUENT_PER_MINUTE = 4.0
PLOSIVE_LIGHT_DEPTH_DB = 3.0
PLOSIVE_MEDIUM_DEPTH_DB = 6.0
PLOSIVE_HEAVY_DEPTH_DB = 10.0

# Byrne et al. 1994 long-term average speech spectrum (combined voices, 70 dB overall), by
# third-octave centre in Hz.
LTASS_DB: dict[int, float] = {
    63: 38.6,
    80: 43.5,
    100: 54.4,
    125: 57.7,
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
    5000: 44.5,
    6300: 44.3,
    8000: 43.7,
    10000: 43.4,
    12500: 41.3,
    16000: 40.7,
}
NORMALISE_HZ = 1000
MUD_BANDS = (160, 200, 250, 315, 400, 500)
BOX_BANDS = (630, 800, 1000, 1250)
HARSH_BANDS = (2000, 2500, 3150, 4000, 5000)
PRESENCE_BANDS = (2500, 3150, 4000, 5000)
AIR_BANDS = (8000, 10000, 12500, 16000)


LEVEL_BOUND_DB = 200.0
MAX_FREQUENCY_HZ = 30000.0
MAX_SPECTRUM_BANDS = 64
MAX_PER_MINUTE = 10000.0
MAX_CREST_DB = 100.0
Level = Annotated[float, Field(ge=-LEVEL_BOUND_DB, le=LEVEL_BOUND_DB)]
Frequency = Annotated[float, Field(ge=0, le=MAX_FREQUENCY_HZ)]


class HumMeasure(DspModel):
    fundamental_hz: Literal[50, 60]
    level_dbfs: Level


class SibilanceMeasure(DspModel):
    ratio_p95_db: Level
    peak_hz: Frequency


class PlosiveMeasure(DspModel):
    per_minute: float = Field(ge=0, le=MAX_PER_MINUTE)


class SpectrumBand(DspModel):
    hz: Frequency
    db: Level


class TakeAnalysis(DspModel):
    """The take measurements mix reads from analysis (see INTERLINKING)."""

    integrated_lufs: Level | None
    active_level_dbfs: Level | None
    noise_floor_dbfs: Level | None
    snr_db: Level | None
    true_peak_dbtp: Level | None
    clipped_sample_ratio: float = Field(ge=0, le=1)
    crest_factor_db: float | None = Field(ge=0, le=MAX_CREST_DB)
    f0_median_hz: Frequency | None
    f0_p10_hz: Frequency | None
    hum: HumMeasure | None
    sibilance: SibilanceMeasure | None
    plosives: PlosiveMeasure
    breaths: list[TimeRange] = Field(max_length=MAX_BREATHS)
    spectrum_third_octave_db: list[SpectrumBand] = Field(max_length=MAX_SPECTRUM_BANDS)


Settings = dict[str, dict[str, object]]


@dataclass(frozen=True)
class AutoResult:
    settings: Settings
    actions: list[Action]


class _Builder:
    def __init__(self) -> None:
        self.settings: Settings = {}
        self.actions: list[Action] = []

    def set(self, stage: str, param: str, value: object) -> None:
        self.settings.setdefault(stage, {})[param] = value

    def act(
        self,
        code: str,
        measured: float | None,
        unit: str | None,
        setting: str | None,
        value: float | bool | str | None,
    ) -> None:
        rounded = None if measured is None else round(float(measured), 3)
        shown = round(value, 3) if isinstance(value, float) else value
        self.actions.append(
            Action(code=code, measured=rounded, unit=unit, setting=setting, value=shown)
        )


def _clamp(value: float, bounds: tuple[float, float]) -> float:
    return float(min(max(value, bounds[0]), bounds[1]))


def _denoise(builder: _Builder, analysis: TakeAnalysis) -> None:
    snr = analysis.snr_db
    if snr is None:
        return
    if snr >= SNR_OFF_DB:
        builder.set("denoise", "enabled", False)
        builder.act("denoise", snr, "dB", "denoise.enabled", False)
        return
    amount = NOISY_DENOISE_AMOUNT
    for floor, step_amount in SNR_DENOISE_STEPS:
        if snr >= floor:
            amount = step_amount
            break
    builder.set("denoise", "enabled", True)
    builder.set("denoise", "amount", amount)
    builder.act("denoise", snr, "dB", "denoise.amount", amount)
    _expander(builder, analysis)
    if snr < SNR_NOISY_DB:
        builder.set("gate", "enabled", True)
        builder.act("noisy_room", snr, "dB", "gate.enabled", True)


def _expander(builder: _Builder, analysis: TakeAnalysis) -> None:
    """Downward expansion from just above the room's floor (at the chain's -20 LUFS level), so
    makeup gain and the tone shelves don't lift the denoised room back up in the gaps. The
    gate reads peaks, which sit about 10 dB over the noise's RMS, hence the floor before
    denoise rather than the residual after it."""
    if analysis.noise_floor_dbfs is None or analysis.integrated_lufs is None:
        return
    normalised_floor = analysis.noise_floor_dbfs + INPUT_TARGET_LUFS - analysis.integrated_lufs
    threshold = _clamp(normalised_floor + EXPANDER_ABOVE_FLOOR_DB, EXPANDER_THRESHOLD_RANGE_DB)
    builder.set("gate", "enabled", True)
    builder.set("gate", "threshold_db", threshold)
    builder.set("gate", "ratio", EXPANDER_RATIO)
    builder.act("gate", analysis.noise_floor_dbfs, "dBFS", "gate.threshold_db", threshold)


def _high_pass(builder: _Builder, analysis: TakeAnalysis, preset: Preset, role: Role) -> None:
    if analysis.f0_p10_hz is None:
        return
    delta = ROLE_HIGH_PASS_DELTA_HZ[role]
    if preset.high_pass_hz > HIGH_PASS_RANGE_HZ[1]:
        return
    cutoff = _clamp(HIGH_PASS_F0_FACTOR * analysis.f0_p10_hz, HIGH_PASS_RANGE_HZ) + delta
    builder.set("high_pass", "cutoff_hz", cutoff)
    builder.act("high_pass", analysis.f0_p10_hz, "Hz", "high_pass.cutoff_hz", cutoff)


def _plosives(builder: _Builder, analysis: TakeAnalysis) -> None:
    rate = analysis.plosives.per_minute
    if rate < PLOSIVE_RARE_PER_MINUTE:
        depth = PLOSIVE_LIGHT_DEPTH_DB
    elif rate <= PLOSIVE_FREQUENT_PER_MINUTE:
        depth = PLOSIVE_MEDIUM_DEPTH_DB
    else:
        depth = PLOSIVE_HEAVY_DEPTH_DB
    builder.set("plosive", "enabled", True)
    builder.set("plosive", "depth_db", depth)
    builder.act("plosive", rate, "per_minute", "plosive.depth_db", depth)


def _relative_spectrum(analysis: TakeAnalysis) -> dict[int, float]:
    measured = {round(band.hz): band.db for band in analysis.spectrum_third_octave_db}
    centres = [hz for hz in LTASS_DB if hz in measured]
    if NORMALISE_HZ not in measured or len(centres) < 3:
        return {}
    levels = np.array([measured[hz] for hz in centres])
    smoothed = np.convolve(np.pad(levels, 1, mode="edge"), np.ones(3) / 3.0, mode="valid")
    reference = np.array([LTASS_DB[hz] for hz in centres])
    at_1k = centres.index(NORMALISE_HZ)
    excess = (smoothed - smoothed[at_1k]) - (reference - reference[at_1k])
    return dict(zip(centres, excess.tolist(), strict=True))


def _worst(
    excess: dict[int, float], bands: tuple[int, ...], sign: float
) -> tuple[int, float] | None:
    present = [(hz, excess[hz]) for hz in bands if hz in excess]
    if not present:
        return None
    hz, value = max(present, key=lambda item: sign * item[1])
    return (hz, value) if sign * value > EXCESS_TRIGGER_DB else None


def _spectrum(builder: _Builder, analysis: TakeAnalysis, preset: Preset, role: Role) -> None:
    excess = _relative_spectrum(analysis)
    if not excess:
        return
    bells: list[dict[str, float]] = []
    for code, bands, q in (("eq_mud", MUD_BANDS, MUD_Q), ("eq_box", BOX_BANDS, MUD_Q)):
        worst = _worst(excess, bands, 1.0)
        if worst is not None:
            cut = -min(EXCESS_CUT_FACTOR * worst[1], MAX_BELL_CUT_DB)
            if code == "eq_mud" and role == "double":
                cut += DOUBLE_MUD_DELTA_DB
            bells.append({"freq_hz": float(worst[0]), "gain_db": cut, "q": q})
            builder.act(code, worst[1], "dB", "eq_corrective.bells", cut)
    harsh = _worst(excess, HARSH_BANDS, 1.0)
    if harsh is not None:
        cut = -min(EXCESS_CUT_FACTOR * harsh[1], MAX_BELL_CUT_DB)
        bells.append({"freq_hz": float(harsh[0]), "gain_db": cut, "q": HARSH_Q})
        builder.act("eq_harsh", harsh[1], "dB", "eq_corrective.bells", cut)
    if bells:
        builder.set("eq_corrective", "bells", bells)
    presence_gap = _worst(excess, PRESENCE_BANDS, -1.0)
    if presence_gap is not None and harsh is None:
        lift = min(-EXCESS_CUT_FACTOR * presence_gap[1], PRESENCE_RAISE_MAX_DB)
        raised = min(preset.presence_db + lift, TONE_GAIN_MAX_DB)
        builder.set("eq_tone", "presence_db", raised)
        builder.act("presence", presence_gap[1], "dB", "eq_tone.presence_db", raised)
    air_gap = _worst(excess, AIR_BANDS, -1.0)
    if air_gap is not None:
        lift = min(-EXCESS_CUT_FACTOR * air_gap[1], AIR_RAISE_MAX_DB)
        raised = min(preset.air_db + lift, TONE_GAIN_MAX_DB)
        builder.set("eq_tone", "air_db", raised)
        builder.act("air", air_gap[1], "dB", "eq_tone.air_db", raised)


def _de_ess(builder: _Builder, analysis: TakeAnalysis, role: Role) -> None:
    sibilance = analysis.sibilance
    if sibilance is None:
        return
    threshold = sibilance.ratio_p95_db + SIBILANCE_THRESHOLD_OFFSET_DB
    if role == "double":
        threshold += DOUBLE_DE_ESS_DELTA_DB
    low = _clamp(DE_ESS_BAND_FACTORS[0] * sibilance.peak_hz, DE_ESS_LOW_RANGE_HZ)
    high = _clamp(DE_ESS_BAND_FACTORS[1] * sibilance.peak_hz, DE_ESS_HIGH_RANGE_HZ)
    high = max(high, min(low + DE_ESS_MIN_WIDTH_HZ, DE_ESS_HIGH_RANGE_HZ[1]))
    builder.set("de_ess", "enabled", True)
    builder.set("de_ess", "threshold_rel_db", _clamp(threshold, (-30.0, 0.0)))
    builder.set("de_ess", "low_hz", low)
    builder.set("de_ess", "high_hz", high)
    if sibilance.ratio_p95_db > HARSH_SIBILANCE_RATIO_DB:
        builder.set("de_ess", "depth_db", HARSH_SIBILANCE_DEPTH_DB)
    builder.act("de_ess", sibilance.ratio_p95_db, "dB", "de_ess.threshold_rel_db", threshold)


def _dynamics(builder: _Builder, analysis: TakeAnalysis) -> None:
    crest = analysis.crest_factor_db
    if crest is None:
        return
    threshold = _clamp(
        PEAK_THRESHOLD_BASE_DB + (crest - CREST_REFERENCE_DB), PEAK_THRESHOLD_RANGE_DB
    )
    builder.set("compressor", "peak_threshold_db", threshold)
    if crest > HIGH_CREST_DB:
        builder.set("compressor", "leveler_ratio", HIGH_CREST_LEVELER_RATIO)
    builder.act("dynamics", crest, "dB", "compressor.peak_threshold_db", threshold)


def auto_engineer(role: Role, preset: Preset, analysis: TakeAnalysis) -> AutoResult:
    builder = _Builder()
    if analysis.integrated_lufs is not None:
        gain = _clamp(
            INPUT_TARGET_LUFS - analysis.integrated_lufs,
            (-INPUT_GAIN_LIMIT_DB, INPUT_GAIN_LIMIT_DB),
        )
        builder.act("input_gain", analysis.integrated_lufs, "LUFS", "input.gain_db", gain)
    _denoise(builder, analysis)
    if analysis.hum is not None and analysis.hum.level_dbfs > HUM_MIN_LEVEL_DBFS:
        builder.set("hum", "enabled", True)
        builder.set("hum", "fundamental_hz", analysis.hum.fundamental_hz)
        builder.act(
            "hum",
            analysis.hum.level_dbfs,
            "dBFS",
            "hum.fundamental_hz",
            analysis.hum.fundamental_hz,
        )
    _high_pass(builder, analysis, preset, role)
    _plosives(builder, analysis)
    if analysis.breaths:
        builder.set("breath", "enabled", True)
        builder.set("breath", "depth_db", BREATH_DEPTH_DB)
        builder.set("breath", "regions", [r.model_dump() for r in analysis.breaths])
        builder.act(
            "breath", float(len(analysis.breaths)), "count", "breath.depth_db", BREATH_DEPTH_DB
        )
    _spectrum(builder, analysis, preset, role)
    _de_ess(builder, analysis, role)
    _dynamics(builder, analysis)
    if analysis.clipped_sample_ratio > CLIPPED_RATIO_LIMIT:
        builder.act("input_clipped", analysis.clipped_sample_ratio, "ratio", None, None)
    if (
        analysis.active_level_dbfs is not None
        and analysis.active_level_dbfs < QUIET_ACTIVE_LEVEL_DBFS
    ):
        builder.act("recorded_too_quiet", analysis.active_level_dbfs, "dBFS", None, None)
    return AutoResult(builder.settings, builder.actions[:MAX_ACTIONS])
