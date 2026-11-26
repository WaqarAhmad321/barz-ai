from typing import Literal

from pydantic import Field

from app.analysis.beat.schemas import Mode, TempoCandidateOut
from app.analysis.models import OutputFile, Status
from app.core.schemas import StorageKey, StrictModel

MAX_OFFSET_MS = 600_000


class BeatKeyHint(StrictModel):
    pitch_class: int = Field(ge=0, le=11)
    mode: Mode
    confidence: float = Field(ge=0, le=1)


class TakeBeatInput(StrictModel):
    processing_key: StorageKey
    offset_ms: float = Field(ge=-MAX_OFFSET_MS, le=MAX_OFFSET_MS)
    contains_beat: bool = False
    key: BeatKeyHint | None = None


class SignalOutputs(StrictModel):
    data: StorageKey


class TakeSignalRequest(StrictModel):
    analysis_id: str = Field(min_length=1, max_length=64)
    input_key: StorageKey
    outputs: SignalOutputs
    original_lossless: bool
    beat: TakeBeatInput | None = None


class Span(StrictModel):
    start_ms: float
    end_ms: float


class ClipEvent(StrictModel):
    time_ms: float
    duration_ms: float


class Clipping(StrictModel):
    count: int
    events: list[ClipEvent]
    clipped_sample_ratio: float
    status: Status
    note: str | None


class Hum(StrictModel):
    freq_hz: Literal[50, 60] | None
    level_dbfs: float | None
    prominence_db: float
    status: Status


class PlosiveEvent(StrictModel):
    time_ms: float
    low_band_peak_db: float


class Plosives(StrictModel):
    count: int
    per_minute: float
    events: list[PlosiveEvent]
    status: Status


class SibilanceEvent(StrictModel):
    time_ms: float
    duration_ms: float
    ratio_db: float


class Sibilance(StrictModel):
    ratio_p95_db: float | None
    peak_hz: float | None
    count: int
    per_minute: float
    events: list[SibilanceEvent]
    status: Status


class LevelSpan(StrictModel):
    start_ms: float
    end_ms: float
    kind: Literal["dip", "jump"]
    delta_lu: float


class LevelConsistency(StrictModel):
    window_ms: int
    hop_ms: int
    drift_lu: float | None
    spans: list[LevelSpan]
    status: Status


class QualityMetric(StrictModel):
    metric: str
    value: float | None
    unit: str
    status: Status
    lower_is_better: bool


class Quality(StrictModel):
    vocal_found: bool
    integrated_lufs: float | None
    active_level_dbfs: float | None
    noise_floor_dbfs: float | None
    snr_db: float | None
    true_peak_dbtp: float
    sample_peak_dbfs: float
    crest_factor_db: float | None
    clipped_sample_ratio: float
    dc_offset: float
    f0_median_hz: float | None
    f0_p10_hz: float | None
    bandwidth_hz: float
    room_decay_db_per_s: float | None
    spectrum_third_octave_db: list[float]
    clipping: Clipping
    hum: Hum
    plosives: Plosives
    sibilance: Sibilance
    level_consistency: LevelConsistency
    statuses: dict[str, Status]
    metrics: list[QualityMetric]
    notes: list[str]


class NucleusOut(StrictModel):
    peak_ms: float
    vowel_onset_ms: float
    intensity_db: float


class BreathOut(StrictModel):
    start_ms: float
    end_ms: float
    level_db: float


class PitchNote(StrictModel):
    start_ms: float
    end_ms: float
    midi: int
    name: str
    cents_off: float


class PitchRange(StrictModel):
    low_midi: int
    high_midi: int
    low_name: str
    high_name: str


class Pitch(StrictModel):
    has_sung_parts: bool
    sung_s: float
    notes: list[PitchNote]
    stability_cents: float | None
    range: PitchRange | None
    in_key_pct: float | None


class BleedOut(StrictModel):
    detected: bool
    level_db: float | None
    measured_offset_ms: float | None
    offset_difference_ms: float | None
    normalised_peak: float
    peak_to_median: float
    confidence: float
    searched_ms: float
    status: Status


class TakeTempo(StrictModel):
    source: Literal["estimated_from_take"]
    bpm: float
    confidence: float
    candidates: list[TempoCandidateOut]
    beats_ms: list[float]
    downbeats_ms: list[float]


class TakeSignalResponse(StrictModel):
    analysis_id: str
    analyzer_version: str
    params_hash: str
    duration_ms: int
    quality: Quality
    activity: list[Span]
    nuclei: list[NucleusOut]
    breaths: list[BreathOut]
    pitch: Pitch
    bleed: BleedOut | None
    bleed_skipped_reason: Literal["no_beat"] | None
    take_tempo: TakeTempo | None
    data_file: OutputFile
