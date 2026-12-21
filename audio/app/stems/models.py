"""Request and response models for /v1/stems/*, mirrored by the server's stems module."""

from typing import Annotated, Literal

from pydantic import Field

from app.analysis.models import OutputFile
from app.core.schemas import StorageKey, StrictModel

StemName = Literal["vocals", "drums", "bass", "other"]
STEM_NAMES: tuple[StemName, ...] = ("vocals", "drums", "bass", "other")
MIN_DURATION_S = 1
MAX_DURATION_S = 900


class StemOutputs(StrictModel):
    audio: StorageKey
    peaks: StorageKey


class SplitOutputs(StrictModel):
    vocals: StemOutputs
    drums: StemOutputs
    bass: StemOutputs
    other: StemOutputs


class SplitRequest(StrictModel):
    input_key: StorageKey
    max_duration_s: Annotated[int, Field(ge=MIN_DURATION_S, le=MAX_DURATION_S)]
    outputs: SplitOutputs


class StemFiles(StrictModel):
    audio: OutputFile
    peaks: OutputFile


class SplitStems(StrictModel):
    vocals: StemFiles
    drums: StemFiles
    bass: StemFiles
    other: StemFiles


class SplitResponse(StrictModel):
    model: str
    duration_ms: int
    sample_rate: int
    stems: SplitStems


class MixdownRequest(StrictModel):
    input_keys: Annotated[list[StorageKey], Field(min_length=1, max_length=len(STEM_NAMES))]
    output_key: StorageKey


class MixdownResponse(StrictModel):
    output: OutputFile
    duration_ms: int
    gain_db: float
