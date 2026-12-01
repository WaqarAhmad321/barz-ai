from typing import Literal

from pydantic import Field

from app.analysis.models import OutputFile
from app.core.schemas import StorageKey, StrictModel

Mode = Literal["major", "minor"]


class BeatHints(StrictModel):
    bpm: float | None = Field(default=None, ge=40, le=240)
    downbeat_shift: int = Field(default=0, ge=0, le=3)


class BeatOutputs(StrictModel):
    data: StorageKey


class BeatAnalysisRequest(StrictModel):
    analysis_id: str = Field(min_length=1, max_length=64)
    input_key: StorageKey
    outputs: BeatOutputs
    hints: BeatHints = BeatHints()


class TempoCandidateOut(StrictModel):
    bpm: float
    score: float


class Tempo(StrictModel):
    bpm: float
    confidence: float
    candidates: list[TempoCandidateOut]
    source: Literal["detected", "hint"]


class BeatGrid(StrictModel):
    beats_ms: list[float]
    downbeats_ms: list[float]
    measure_count: int
    pickup_beats: int
    beat_period_ms: float
    constant_tempo: bool
    drift_ms: float
    downbeat_confidence: float
    downbeat_shift: int


class KeyRef(StrictModel):
    pitch_class: int
    mode: Mode
    name: str
    camelot: str


class Key(KeyRef):
    confidence: float
    runner_up: KeyRef


class BeatLoudness(StrictModel):
    integrated_lufs: float | None
    true_peak_dbtp: float
    sample_peak_dbfs: float
    lra_lu: float | None


class Energy(StrictModel):
    per_measure: list[float]
    mean: float


class SectionOut(StrictModel):
    start_measure: int
    end_measure: int
    group: str
    energy_level: Literal["low", "mid", "high"]
    hint: Literal["intro", "outro", "possible_hook"] | None


class BeatAnalysisResponse(StrictModel):
    analysis_id: str
    analyzer_version: str
    params_hash: str
    duration_ms: int
    tempo: Tempo
    grid: BeatGrid
    key: Key
    loudness: BeatLoudness
    energy: Energy
    vocal_band_density: list[float]
    sections: list[SectionOut]
    data_file: OutputFile
