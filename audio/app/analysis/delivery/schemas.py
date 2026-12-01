from typing import Literal

from pydantic import Field

from app.analysis.align.schemas import PerformedBar, UnplacedWord
from app.analysis.take.schemas import BreathOut, NucleusOut, Span
from app.core.schemas import StorageKey, StrictModel

BarClass = Literal["in_pocket", "slightly_ahead", "slightly_behind", "rushed", "late", "unknown"]
ClarityFlag = Literal["unclear_to_aligner", "muffled", "unplaced"]


class DeliveryGrid(StrictModel):
    beats_ms: list[float] = Field(min_length=2, max_length=4000)
    downbeats_ms: list[float] = Field(max_length=1000)
    bpm: float = Field(ge=20, le=500)
    source: Literal["beat", "estimated_from_take"]


class DeliveryAlignment(StrictModel):
    method: Literal["ctc", "onset_fallback"]
    mean_confidence: float | None
    performed_bars: list[PerformedBar] = Field(max_length=1200)
    unplaced: list[UnplacedWord] = Field(max_length=4000)


class BleedHint(StrictModel):
    detected: bool
    measured_offset_ms: float | None


class ReferenceWord(StrictModel):
    index: int
    beat_time_ms: float
    confidence: float


class ReferenceBar(StrictModel):
    bar_ref: str
    occurrence: int
    words: list[ReferenceWord]


class TakeDeliveryRequest(StrictModel):
    analysis_id: str = Field(min_length=1, max_length=64)
    duration_ms: float = Field(gt=0)
    signal_data_key: StorageKey
    offset_ms: float
    role: Literal["main", "double", "adlib"]
    take_source: Literal["recorded", "uploaded"]
    grid: DeliveryGrid | None
    nuclei: list[NucleusOut] = Field(max_length=20000)
    activity: list[Span] = Field(max_length=5000)
    breaths: list[BreathOut] = Field(max_length=2000)
    alignment: DeliveryAlignment | None
    written_syllables: dict[str, int] = Field(default_factory=dict)
    bleed: BleedHint | None = None
    main_reference: list[ReferenceBar] | None = None


class Pronunciation(StrictModel):
    flag: bool
    weakest_code: str | None
    expected_ipa: list[str]
    heard_ipa: str | None
    weakest_confidence: float | None
    muffled: bool


class WordTiming(StrictModel):
    bar_ref: str
    occurrence: int
    index: int
    timing_point_ms: float
    beat_time_ms: float
    timing_source: Literal["vowel_onset", "aligned"]
    deviation_ms: float | None
    confidence: float
    clarity_flags: list[ClarityFlag]
    clarity_ratio_db: float | None
    pronunciation: Pronunciation | None


class BarTiming(StrictModel):
    ref: str
    occurrence: int
    measure: int | None
    start_ms: float
    end_ms: float
    subdivision: Literal["straight", "triplet"] | None
    grid_step_ms: float | None
    mean_rel_ms: float | None
    spread_ms: float | None
    drift_ms_per_beat: float | None
    bar_class: BarClass
    confident_words: int
    written: int | None
    delivered: int
    rate_per_s: float | None
    syllable_flag: bool
    mid_bar_breaths: int


class Pause(StrictModel):
    start_ms: float
    duration_ms: float
    measure: int | None
    beat_position: float | None
    after_ref: str | None
    kind: Literal["breath", "silence"]


class BreathPlan(StrictModel):
    breaths_per_minute: float
    longest_run_s: float
    longest_run_flagged: bool
    mid_bar_breaths: int


class PronunciationSummary(StrictModel):
    available: bool
    reason: Literal["alignment_not_confident", "too_few_words", "no_alignment"] | None
    flagged_words: int


class DoubleSync(StrictModel):
    available: bool
    reason: Literal["no_best_main", "no_shared_words"] | None
    median_abs_ms: float | None
    within_30ms_pct: float | None
    loose_bar_refs: list[str]


class DeliverySummary(StrictModel):
    pocket_ms: float | None
    pocket_label: Literal["on_the_beat", "laid_back", "pushing"] | None
    tightness_ms: float | None
    on_grid_pct: float | None
    tolerance_ms: float | None
    delivered_rate: float | None
    confident_words: int
    suggested_nudge_ms: float | None
    nudge_reason: Literal["possible_latency_error", "beat_in_take"] | None


class TakeDeliveryResponse(StrictModel):
    analysis_id: str
    analyzer_version: str
    params_hash: str
    timing_unit: Literal["bars", "measures"]
    grid_source: Literal["beat", "estimated_from_take"] | None
    timing_skipped_reason: Literal["no_beat"] | None
    summary: DeliverySummary
    bars: list[BarTiming]
    words: list[WordTiming]
    pauses: list[Pause]
    breath_plan: BreathPlan
    pronunciation: PronunciationSummary
    double_sync: DoubleSync | None
