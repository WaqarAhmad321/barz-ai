from typing import Literal

from app.analysis.models import OutputFile, SubjectKind
from app.core.schemas import StorageKey, StrictModel

IngestWarning = Literal[
    "silent_channel_dropped", "mostly_silent", "clipped_source", "low_sample_rate"
]


class IngestOutputs(StrictModel):
    processing: StorageKey
    sync: StorageKey
    stream: StorageKey
    peaks: StorageKey


class IngestRequest(StrictModel):
    subject: SubjectKind
    input_key: StorageKey
    outputs: IngestOutputs


class OriginalAudio(StrictModel):
    container: str
    codec: str
    sample_rate: int
    channels: int
    bit_depth: int | None
    lossless: bool


class AudioCopy(OutputFile):
    sample_rate: int
    channels: int
    bit_depth: int


class IngestResponse(StrictModel):
    analyzer_version: str
    duration_ms: int
    frames: int
    sample_rate: int
    channels: int
    original: OriginalAudio
    processing: AudioCopy
    sync: AudioCopy | None
    stream: OutputFile
    peaks: OutputFile
    warnings: list[IngestWarning]
