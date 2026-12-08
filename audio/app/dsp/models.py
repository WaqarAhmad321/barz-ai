"""Request and response models for /v1/dsp/*, mirrored by the server in mix/dsp-client.ts."""

from typing import Annotated, Literal, Self

from pydantic import (
    BaseModel,
    ConfigDict,
    Field,
    StringConstraints,
    field_validator,
    model_validator,
)

STORAGE_KEY_MAX_LENGTH = 512
MAX_TIME_MS = 600_000
MIN_RANGE_MS = 5_000
MAX_RANGE_MS = 60_000
MIN_CLIP_MS = 100
MAX_TRACKS = 24
MAX_BREATHS = 1000
MAX_BELLS = 3
BEAT_SOLO_ID = "beat"
TAG_MAX_LENGTH = 200
AUTO_GAIN_LIMIT_DB = 40.0
LEVEL_LIMIT_DB = 200.0

StorageKey = Annotated[str, StringConstraints(min_length=1, max_length=STORAGE_KEY_MAX_LENGTH)]
PlanHash = Annotated[str, StringConstraints(pattern=r"^[0-9a-f]{64}$")]
TrackId = Annotated[str, StringConstraints(pattern=r"^[A-Za-z0-9_-]{1,64}$")]
Variant = Literal["processed", "bypass"]
Role = Literal["main", "double", "adlib"]


class DspModel(BaseModel):
    model_config = ConfigDict(extra="forbid", frozen=True, allow_inf_nan=False)


class Measurements(DspModel):
    integrated_lufs: float | None
    short_term_max_lufs: float | None
    lra_lu: float | None
    true_peak_dbtp: float | None
    sample_peak_dbfs: float | None
    plr_db: float | None
    correlation: float | None
    silent: bool


class VocalMeasurements(Measurements):
    noise_floor_dbfs: float | None
    sibilance_ratio_db: float | None


class TimeRange(DspModel):
    start_ms: float = Field(ge=0, le=MAX_TIME_MS)
    end_ms: float = Field(gt=0, le=MAX_TIME_MS)

    @model_validator(mode="after")
    def _ordered(self) -> Self:
        if self.end_ms <= self.start_ms:
            raise ValueError("end_ms must be after start_ms")
        return self


class RenderRange(DspModel):
    start_ms: int = Field(ge=0, le=MAX_TIME_MS)
    end_ms: int = Field(gt=0, le=MAX_TIME_MS)

    @model_validator(mode="after")
    def _length(self) -> Self:
        length = self.end_ms - self.start_ms
        if not MIN_RANGE_MS <= length <= MAX_RANGE_MS:
            raise ValueError("a range lasts 5 to 60 seconds")
        return self


class InputStage(DspModel):
    trim_db: float = Field(ge=-12, le=12)


class HumStage(DspModel):
    enabled: bool
    fundamental_hz: Literal[50, 60]
    depth_db: float = Field(ge=-40, le=0)


class DenoiseStage(DspModel):
    enabled: bool
    amount: float = Field(ge=0, le=0.9)


class HighPassStage(DspModel):
    enabled: bool
    cutoff_hz: float = Field(ge=40, le=600)


class PlosiveStage(DspModel):
    enabled: bool
    depth_db: float = Field(ge=0, le=12)


class BreathStage(DspModel):
    enabled: bool
    depth_db: float = Field(ge=0, le=15)
    regions: list[TimeRange] = Field(max_length=MAX_BREATHS)


class GateStage(DspModel):
    enabled: bool
    threshold_db: float = Field(ge=-80, le=-20)
    ratio: float = Field(ge=1, le=4)


class RiderStage(DspModel):
    enabled: bool
    range_db: float = Field(ge=0, le=12)
    speed_ms: float = Field(ge=50, le=1000)
    target_offset_db: float = Field(ge=-12, le=12)


class Bell(DspModel):
    freq_hz: float = Field(ge=100, le=8000)
    gain_db: float = Field(ge=-12, le=0)
    q: float = Field(ge=0.5, le=8)


class EqCorrectiveStage(DspModel):
    enabled: bool
    bells: list[Bell] = Field(max_length=MAX_BELLS)


class CompressorStage(DspModel):
    enabled: bool
    peak_threshold_db: float = Field(ge=-40, le=0)
    peak_ratio: float = Field(ge=3, le=8)
    peak_attack_ms: float = Field(ge=0.5, le=5)
    peak_release_ms: float = Field(ge=30, le=100)
    leveler_threshold_db: float = Field(ge=-40, le=0)
    leveler_ratio: float = Field(ge=1.5, le=3)
    leveler_attack_ms: float = Field(ge=10, le=30)
    leveler_release_ms: float = Field(ge=100, le=300)
    makeup_db: float = Field(ge=0, le=18)


class ParallelStage(DspModel):
    enabled: bool
    threshold_db: float = Field(ge=-40, le=0)
    blend_db: float = Field(ge=-40, le=-3)


class MultibandStage(DspModel):
    """Three bands split at low_hz and high_hz; the bounds keep high_hz above low_hz."""

    enabled: bool
    low_hz: float = Field(ge=80, le=1000)
    high_hz: float = Field(ge=1500, le=10000)
    low_threshold_db: float = Field(ge=-60, le=0)
    mid_threshold_db: float = Field(ge=-60, le=0)
    high_threshold_db: float = Field(ge=-60, le=0)
    ratio: float = Field(ge=1, le=10)


class EqToneStage(DspModel):
    enabled: bool
    warmth_hz: float = Field(ge=120, le=300)
    warmth_db: float = Field(ge=-6, le=6)
    presence_hz: float = Field(ge=2000, le=6000)
    presence_db: float = Field(ge=-6, le=6)
    air_hz: float = Field(ge=8000, le=16000)
    air_db: float = Field(ge=-6, le=6)


class DeEssStage(DspModel):
    enabled: bool
    low_hz: float = Field(ge=3500, le=8000)
    high_hz: float = Field(ge=6000, le=12000)
    threshold_rel_db: float = Field(ge=-30, le=0)
    ratio: float = Field(ge=1, le=10)
    depth_db: float = Field(ge=0, le=14)

    @model_validator(mode="after")
    def _band(self) -> Self:
        if self.high_hz <= self.low_hz:
            raise ValueError("high_hz must be above low_hz")
        return self


class ColorStage(DspModel):
    enabled: bool
    low_pass_hz: float | None = Field(ge=2000, le=20000)
    bit_depth: float | None = Field(ge=6, le=16)


class SaturationStage(DspModel):
    enabled: bool
    drive_db: float = Field(ge=0, le=18)
    bias: float = Field(ge=0, le=0.3)
    mix: float = Field(ge=0, le=1)


class DoubleStage(DspModel):
    enabled: bool
    amount: float = Field(ge=0, le=1)


class OutputStage(DspModel):
    ceiling_db: float = Field(ge=-6, le=-0.5)


ReorderableStage = Literal[
    "eq_corrective",
    "compressor",
    "multiband",
    "parallel",
    "eq_tone",
    "de_ess",
    "color",
    "saturation",
]
DEFAULT_STAGE_ORDER: tuple[ReorderableStage, ...] = (
    "eq_corrective",
    "compressor",
    "parallel",
    "multiband",
    "eq_tone",
    "de_ess",
    "color",
    "saturation",
)
STAGES_BEFORE_ORDER = ("input", "hum", "denoise", "high_pass", "plosive", "breath", "gate", "rider")
STAGES_AFTER_ORDER = ("double", "output")
STAGE_ORDER: tuple[str, ...] = (*STAGES_BEFORE_ORDER, *DEFAULT_STAGE_ORDER, *STAGES_AFTER_ORDER)
DEFAULT_RIDER = RiderStage(enabled=False, range_db=6.0, speed_ms=300.0, target_offset_db=0.0)
DEFAULT_MULTIBAND = MultibandStage(
    enabled=False,
    low_hz=250.0,
    high_hz=4000.0,
    low_threshold_db=-24.0,
    mid_threshold_db=-24.0,
    high_threshold_db=-24.0,
    ratio=3.0,
)


class ChainPlan(DspModel):
    """Stages added after launch default to their old behaviour (bypassed, today's order), so a
    stored plan without them still validates and, since the plan hash leaves out fields at their
    default, keeps its hash."""

    input: InputStage
    hum: HumStage
    denoise: DenoiseStage
    high_pass: HighPassStage
    plosive: PlosiveStage
    breath: BreathStage
    gate: GateStage
    rider: RiderStage = DEFAULT_RIDER
    eq_corrective: EqCorrectiveStage
    compressor: CompressorStage
    parallel: ParallelStage
    multiband: MultibandStage = DEFAULT_MULTIBAND
    eq_tone: EqToneStage
    de_ess: DeEssStage
    color: ColorStage
    saturation: SaturationStage
    double: DoubleStage
    output: OutputStage
    stage_order: tuple[ReorderableStage, ...] = DEFAULT_STAGE_ORDER

    @field_validator("stage_order")
    @classmethod
    def _permutation(cls, order: tuple[ReorderableStage, ...]) -> tuple[ReorderableStage, ...]:
        if sorted(order) != sorted(DEFAULT_STAGE_ORDER):
            raise ValueError(
                f"stage_order must list each of {sorted(DEFAULT_STAGE_ORDER)} exactly once"
            )
        return order


class StageReport(DspModel):
    stage: str
    applied: bool
    gain_db: float | None = None
    reduction_avg_db: float | None = None
    reduction_max_db: float | None = None
    noise_floor_before_dbfs: float | None = None
    noise_floor_after_dbfs: float | None = None
    mode: str | None = None


class Action(DspModel):
    code: str
    measured: float | None
    unit: str | None
    setting: str | None
    value: float | bool | str | None


class OutputFile(DspModel):
    key: str
    bytes: int
    sha256: str


class ChainOutput(DspModel):
    audio_key: StorageKey
    peaks_key: StorageKey


class ChainRequest(DspModel):
    take_key: StorageKey
    variant: Variant
    range: RenderRange | None
    plan: ChainPlan
    plan_hash: PlanHash
    output: ChainOutput


class ChainResponse(DspModel):
    dsp_version: str
    plan_hash: str
    variant: Variant
    sample_rate: int
    channels: int
    start_ms: float
    duration_ms: float
    measurements: VocalMeasurements
    input_measurements: VocalMeasurements
    input_gain_db: float
    stage_report: list[StageReport]
    actions: list[Action]
    outputs: list[OutputFile]


class Clip(DspModel):
    start_ms: float = Field(ge=0, le=MAX_TIME_MS)
    end_ms: float = Field(gt=0, le=MAX_TIME_MS)

    @model_validator(mode="after")
    def _length(self) -> Self:
        if self.end_ms - self.start_ms < MIN_CLIP_MS:
            raise ValueError("a clip lasts at least 100 ms")
        return self


class Sends(DspModel):
    reverb_db: float | None = Field(ge=-60, le=0)
    delay_db: float | None = Field(ge=-60, le=0)


class MixTrack(DspModel):
    id: TrackId
    role: Role
    stem_key: StorageKey
    offset_ms: float = Field(ge=-MAX_TIME_MS, le=MAX_TIME_MS)
    nudge_ms: float = Field(ge=-1000, le=1000)
    clip: Clip | None
    gain_trim_db: float = Field(ge=-60, le=12)
    auto_level: bool
    level_offset_lu: float = Field(ge=-24, le=12)
    pan: float = Field(ge=-100, le=100)
    mute: bool
    sends: Sends


class Duck(DspModel):
    mode: Literal["off", "presence", "full"]
    depth_db: float = Field(ge=0, le=9)


class BeatPlan(DspModel):
    key: StorageKey | None
    gain_trim_db: float = Field(ge=-24, le=12)
    auto_level: bool
    mute: bool
    duck: Duck


class ReverbBus(DspModel):
    type: Literal["tight", "room", "hall"]
    predelay_ms: float = Field(ge=0, le=80)
    size: float = Field(ge=0, le=1)
    damping: float = Field(ge=0, le=1)
    tone_hz: float = Field(ge=3000, le=12000)
    duck_db: float = Field(default=0.0, ge=0, le=12)


SLAP_NOTE = "slap"
DelayNote = Literal["1/4", "1/8", "1/8d", "1/4t", "1/16", "slap"]
DEFAULT_SLAP_MS = 100.0


class DelayBus(DspModel):
    """`note` "slap" is a short slapback echo at slap_ms whatever the BPM; the other notes sync
    to the BPM, and no note uses ms."""

    note: DelayNote | None
    ms: float = Field(ge=20, le=1000)
    bpm: float | None = Field(ge=40, le=240)
    feedback: float = Field(ge=0, le=0.5)
    tone_hz: float = Field(ge=3000, le=12000)
    wide: bool
    duck: float = Field(ge=0, le=100)
    slap_ms: float = Field(default=DEFAULT_SLAP_MS, ge=60, le=160)


class Buses(DspModel):
    vocal_glue: float = Field(ge=0, le=100)
    reverb: ReverbBus
    delay: DelayBus


class TrackStaging(DspModel):
    """A track's whole-song staging: its auto gain (null for a silent stem) and its loudness
    over the beat at 0 dB (null without beat overlap)."""

    track_id: TrackId
    auto_gain_db: float | None = Field(ge=-AUTO_GAIN_LIMIT_DB, le=AUTO_GAIN_LIMIT_DB)
    over_beat_unity_lu: float | None = Field(ge=-LEVEL_LIMIT_DB, le=LEVEL_LIMIT_DB)


class MixStaging(DspModel):
    """Whole-song values a mix computes and a range render can reuse: the beat gain, each
    track's auto gain, and the vocal and main bus levels the glue and ducking key on. `basis`
    hashes every plan input these values depend on; a range refuses staging whose basis isn't
    its own."""

    basis: PlanHash
    beat_gain_db: float | None = Field(ge=-LEVEL_LIMIT_DB, le=LEVEL_LIMIT_DB)
    vocal_active_db: float | None = Field(ge=-LEVEL_LIMIT_DB, le=LEVEL_LIMIT_DB)
    main_active_db: float | None = Field(ge=-LEVEL_LIMIT_DB, le=LEVEL_LIMIT_DB)
    tracks: list[TrackStaging] = Field(max_length=MAX_TRACKS)


class MixPlan(DspModel):
    variant: Variant
    range: RenderRange | None
    solo: list[str] = Field(max_length=MAX_TRACKS + 1)
    beat: BeatPlan
    tracks: list[MixTrack] = Field(max_length=MAX_TRACKS)
    buses: Buses
    staging: MixStaging | None

    @model_validator(mode="after")
    def _ids(self) -> Self:
        ids = [track.id for track in self.tracks]
        if len(set(ids)) != len(ids):
            raise ValueError("track ids must be unique")
        if BEAT_SOLO_ID in ids:
            raise ValueError(f"'{BEAT_SOLO_ID}' is reserved for soloing the beat")
        unknown = set(self.solo) - {*ids, BEAT_SOLO_ID}
        if unknown:
            raise ValueError(f"solo names unknown tracks: {sorted(unknown)}")
        if not self.tracks and self.beat.key is None:
            raise ValueError("a mix needs a beat or at least one track")
        if self.staging is not None:
            if self.range is None:
                raise ValueError("staging is for range renders only: a full mix measures its own")
            staged = [entry.track_id for entry in self.staging.tracks]
            if sorted(staged) != sorted(ids):
                raise ValueError("staging must list every track of the plan exactly once")
            if (self.staging.beat_gain_db is None) != (self.beat.key is None):
                raise ValueError("staging has a beat gain exactly when the plan has a beat")
        return self


class MixOutput(DspModel):
    audio_key: StorageKey
    listen_key: StorageKey | None
    peaks_key: StorageKey


class MixRequest(DspModel):
    plan: MixPlan
    plan_hash: PlanHash
    output: MixOutput

    @model_validator(mode="after")
    def _outputs(self) -> Self:
        full = self.plan.range is None
        if full and self.output.listen_key is None:
            raise ValueError("a full mix writes a listen copy: listen_key is required")
        if not full and self.output.listen_key is not None:
            raise ValueError("a range mix is its own listen copy: listen_key must be null")
        return self


class TrackGain(DspModel):
    track_id: str
    auto_gain_db: float | None
    effective_gain_db: float
    over_beat_lu: float | None
    silent: bool


class MixResponse(DspModel):
    dsp_version: str
    plan_hash: str
    variant: Variant
    sample_rate: int
    channels: int
    start_ms: float
    duration_ms: float
    measurements: Measurements
    playback_gain_db: float
    beat_gain_db: float | None
    track_gains: list[TrackGain]
    delay_time_ms: float
    delay_synced: bool
    staging: MixStaging
    stage_report: list[StageReport]
    outputs: list[OutputFile]


MasterTarget = Literal["streaming", "apple", "loud", "club", "custom"]


class MasterPlan(DspModel):
    target: MasterTarget
    target_lufs: float = Field(ge=-20, le=-7)
    ceiling_dbtp: float = Field(ge=-3, le=-0.5)
    tilt_db: float = Field(ge=-3, le=3)
    low_db: float = Field(ge=-3, le=3)
    air_db: float = Field(ge=-3, le=3)
    glue: float = Field(ge=0, le=100)
    width: float = Field(ge=-100, le=50)
    mono_bass_hz: Literal[80, 120, 160] | None
    clipper: Literal["auto", "on", "off"]
    output_rate: Literal[44100, 48000]


class MasterOutput(DspModel):
    wav_key: StorageKey
    mp3_key: StorageKey | None
    peaks_key: StorageKey


class ExportTags(DspModel):
    """Written into the WAV LIST INFO chunk (INAM, IART) and the MP3's ID3v2.4 (TIT2, TPE1)."""

    title: str = Field(min_length=1, max_length=TAG_MAX_LENGTH)
    artist: str | None = Field(min_length=1, max_length=TAG_MAX_LENGTH)


class MasterRequest(DspModel):
    mix_key: StorageKey
    plan: MasterPlan
    plan_hash: PlanHash
    tags: ExportTags
    output: MasterOutput


class MasterResult(DspModel):
    target_lufs: float
    achieved_lufs: float | None
    target_reached: bool
    gain_db: float
    limiter_peak_reduction_db: float
    clipper_db: float
    passes: int
    ceiling_dbtp: float
    true_peak_dbtp: float | None


class Mp3Result(DspModel):
    true_peak_dbtp: float | None
    trim_db: float
    encodes: int


class MasterResponse(DspModel):
    dsp_version: str
    plan_hash: str
    sample_rate: int
    channels: int
    duration_ms: float
    measurements: Measurements
    master_result: MasterResult
    stage_report: list[StageReport]
    mp3: Mp3Result | None
    outputs: list[OutputFile]


class VersionResponse(DspModel):
    dsp_version: str
    components: dict[str, str]
