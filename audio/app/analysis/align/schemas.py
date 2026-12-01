from typing import Annotated, Literal

from pydantic import Field, StringConstraints

from app.core.schemas import StorageKey, StrictModel

PhoneCode = Annotated[str, StringConstraints(min_length=1, max_length=4)]
Ref = Annotated[str, StringConstraints(min_length=1, max_length=64)]


class AlignWord(StrictModel):
    pronunciations: list[list[PhoneCode]] = Field(default_factory=list, max_length=2)
    optional: bool = False


class AlignBar(StrictModel):
    ref: Ref
    section_ref: Ref
    words: list[AlignWord] = Field(max_length=60)


class TakeAlignRequest(StrictModel):
    analysis_id: str = Field(min_length=1, max_length=64)
    input_key: StorageKey
    bars: list[AlignBar] = Field(max_length=600)


class PhoneOut(StrictModel):
    code: str
    expected_ipa: list[str]
    heard_ipa: str | None
    confidence: float


class WordOut(StrictModel):
    index: int
    start_ms: float | None
    end_ms: float | None
    confidence: float
    status: Literal["aligned", "low_confidence", "unplaced", "wildcard"]
    phones: list[PhoneOut]


class PerformedBar(StrictModel):
    bar_ref: str
    occurrence: int
    start_ms: float
    end_ms: float
    words: list[WordOut]


class UnplacedWord(StrictModel):
    bar_ref: str
    index: int


class Repeated(StrictModel):
    bar_ref: str
    occurrences: int


class AlignModel(StrictModel):
    name: str
    revision: str
    variant: str


class TakeAlignResponse(StrictModel):
    analysis_id: str
    analyzer_version: str
    params_hash: str
    model: AlignModel | None
    method: Literal["ctc", "onset_fallback"]
    failure_reason: Literal["low_coverage", "no_lyrics", "model_error"] | None
    coverage: float
    mean_confidence: float | None
    margin_per_frame: float | None
    performed_bars: list[PerformedBar]
    unplaced: list[UnplacedWord]
    skipped_bar_refs: list[str]
    repeated: list[Repeated]
