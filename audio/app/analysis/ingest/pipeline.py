from dataclasses import dataclass
from typing import cast

import numpy as np
import soxr

from app.analysis.ingest.schemas import (
    AudioCopy,
    IngestRequest,
    IngestResponse,
    IngestWarning,
    OriginalAudio,
)
from app.analysis.measure import amp_to_db, clip_runs, frame_rms
from app.analysis.models import OutputFile, SubjectKind
from app.analysis.version import ANALYZER_VERSION
from app.core.audio_files import peaks_document, write_flac_output, write_json_output
from app.core.blockwise import column_mean_squares
from app.core.context import CallContext
from app.core.errors import ErrorCode, ServiceError
from app.core.ffmpeg import AudioStream, Probe, decode_to_float, encode_from_float, probe
from app.core.storage import WrittenFile, require_distinct_keys

WORKING_RATE = 48_000
DURATION_LIMITS_S: dict[SubjectKind, tuple[float, float]] = {
    "beat": (10.0, 600.0),
    "take": (3.0, 600.0),
}
SILENT_CHANNEL_GAP_DB = 30.0
LOW_SAMPLE_RATE_HZ = 32_000
SILENT_FRAME_S = 0.05
SILENT_FRAME_DB = -60.0
MOSTLY_SILENT_SHARE = 0.9
HIGH_RES_BIT_DEPTH = 24
STREAM_BITRATE = {"beat": "192k", "take": "128k"}
EXPECTED_EXT = {"processing": "flac", "sync": "flac", "stream": "m4a", "peaks": "json"}
FLAC_MIME = "audio/flac"
STREAM_MIME = "audio/mp4"
PEAKS_MIME = "application/json"
PROBE_TIMEOUT_CAP_S = 30.0
CODEC_TIMEOUT_CAP_S = 180.0
DECODE_BEYOND_LIMIT_S = 1.0


@dataclass(frozen=True)
class ChannelResult:
    samples: np.ndarray
    dropped_silent_channel: bool


def _check_output_keys(request: IngestRequest) -> None:
    outputs = request.outputs.model_dump()
    for role, key in outputs.items():
        if not key.endswith("." + EXPECTED_EXT[role]):
            raise ServiceError(
                ErrorCode.INVALID_REQUEST,
                f"outputs.{role} must be a .{EXPECTED_EXT[role]} key.",
            )
    require_distinct_keys([request.input_key], list(outputs.values()))


def _channel_rms_db(samples: np.ndarray) -> np.ndarray:
    return amp_to_db(np.sqrt(column_mean_squares(samples)))


def apply_channel_rule(samples: np.ndarray, subject: SubjectKind) -> ChannelResult:
    """Beats keep up to two channels; takes become mono (louder channel when the other is
    more than 30 dB quieter, else the average). More than two channels use the first two."""
    first_two = samples[:, :2]
    if subject == "beat" or first_two.shape[1] == 1:
        return ChannelResult(first_two if subject == "beat" else first_two[:, :1], False)
    levels = _channel_rms_db(first_two)
    if abs(levels[0] - levels[1]) > SILENT_CHANNEL_GAP_DB:
        louder = int(np.argmax(levels))
        return ChannelResult(first_two[:, louder : louder + 1], True)
    return ChannelResult(first_two.mean(axis=1, keepdims=True), False)


def _mostly_silent(mono: np.ndarray, sample_rate: int) -> bool:
    levels = amp_to_db(frame_rms(mono, int(SILENT_FRAME_S * sample_rate)))
    return levels.size == 0 or float(np.mean(levels < SILENT_FRAME_DB)) > MOSTLY_SILENT_SHARE


def _resample(samples: np.ndarray, source_rate: int) -> np.ndarray:
    if source_rate == WORKING_RATE:
        return samples
    resampled = soxr.resample(samples, source_rate, WORKING_RATE, quality="VHQ")
    return np.asarray(resampled, dtype=np.float32).reshape(-1, samples.shape[1])


def processing_bit_depth(stream: AudioStream) -> int:
    high_res = stream.is_float_pcm or (
        stream.is_lossless and (stream.bit_depth or 0) >= HIGH_RES_BIT_DEPTH
    )
    return HIGH_RES_BIT_DEPTH if high_res else 16


def _audio_copy(written: WrittenFile, channels: int, bit_depth: int) -> AudioCopy:
    return AudioCopy(
        key=written.key,
        bytes=written.bytes,
        sha256=written.sha256,
        mime=FLAC_MIME,
        ext="flac",
        sample_rate=WORKING_RATE,
        channels=channels,
        bit_depth=bit_depth,
    )


def _output_file(written: WrittenFile, mime: str, ext: str) -> OutputFile:
    return OutputFile(
        key=written.key, bytes=written.bytes, sha256=written.sha256, mime=mime, ext=ext
    )


def _write_stream(
    ctx: CallContext, key: str, samples: np.ndarray, subject: SubjectKind
) -> WrittenFile:
    with ctx.storage.atomic_output(key) as temp:
        encode_from_float(
            samples,
            WORKING_RATE,
            temp,
            codec_args=["-c:a", "aac", "-b:a", STREAM_BITRATE[subject], "-movflags", "+faststart"],
            container="mp4",
            timeout_s=ctx.timeout_s(CODEC_TIMEOUT_CAP_S),
        )
    return ctx.storage.describe(key)


def probe_upload(request: IngestRequest, ctx: CallContext) -> Probe:
    """Checks the output keys and probes the upload; the stream's rate and channel count bound
    how much memory decoding it can take."""
    _check_output_keys(request)
    with ctx.step("probe"):
        probed = probe(
            ctx.storage.input_path(request.input_key), timeout_s=ctx.timeout_s(PROBE_TIMEOUT_CAP_S)
        )
    if probed.audio is None:
        raise ServiceError(ErrorCode.NO_AUDIO_STREAM, "The file has no audio stream.")
    return probed


def max_decode_seconds(subject: SubjectKind) -> float:
    return DURATION_LIMITS_S[subject][1] + DECODE_BEYOND_LIMIT_S


def run_ingest(request: IngestRequest, probed: Probe, ctx: CallContext) -> IngestResponse:
    source = ctx.storage.input_path(request.input_key)
    stream = cast(AudioStream, probed.audio)
    low, high = DURATION_LIMITS_S[request.subject]
    with ctx.step("decode"):
        decoded = decode_to_float(
            source,
            probed,
            max_seconds=max_decode_seconds(request.subject),
            timeout_s=ctx.timeout_s(CODEC_TIMEOUT_CAP_S),
        )
    if decoded.shape[0] == 0:
        raise ServiceError(ErrorCode.AUDIO_UNREADABLE, "The audio stream decoded to no samples.")
    seconds = decoded.shape[0] / stream.sample_rate
    if not low <= seconds <= high:
        measured = f"longer than {high / 60:g} min" if seconds > high else f"{seconds:.1f} s"
        raise ServiceError(
            ErrorCode.DURATION_OUT_OF_RANGE,
            f"A {request.subject} must last {low:g} s to {high / 60:g} min; this one is "
            f"{measured}.",
        )
    warnings: list[IngestWarning] = []
    with ctx.step("channels"):
        channel_result = apply_channel_rule(decoded, request.subject)
        if channel_result.dropped_silent_channel:
            warnings.append("silent_channel_dropped")
        if clip_runs(decoded)[0].size:
            warnings.append("clipped_source")
        if stream.sample_rate < LOW_SAMPLE_RATE_HZ:
            warnings.append("low_sample_rate")
        if _mostly_silent(channel_result.samples.mean(axis=1), stream.sample_rate):
            warnings.append("mostly_silent")
    del decoded
    with ctx.step("resample"):
        working = _resample(channel_result.samples, stream.sample_rate)
    channels = working.shape[1]
    depth = processing_bit_depth(stream)
    with ctx.step("write_processing"):
        processing = write_flac_output(
            ctx.storage, request.outputs.processing, working, WORKING_RATE, depth
        )
    sync = None
    if depth != 16:
        with ctx.step("write_sync"):
            sync = write_flac_output(ctx.storage, request.outputs.sync, working, WORKING_RATE, 16)
    with ctx.step("write_stream"):
        stream_copy = _write_stream(ctx, request.outputs.stream, working, request.subject)
    with ctx.step("write_peaks"):
        peaks = write_json_output(
            ctx.storage, request.outputs.peaks, peaks_document(working, WORKING_RATE)
        )
    frames = working.shape[0]
    ctx.log(input_duration_ms=round(frames * 1000 / WORKING_RATE), subject=request.subject)
    return IngestResponse(
        analyzer_version=ANALYZER_VERSION,
        duration_ms=round(frames * 1000 / WORKING_RATE),
        frames=frames,
        sample_rate=WORKING_RATE,
        channels=channels,
        original=OriginalAudio(
            container=probed.demuxer,
            codec=stream.codec,
            sample_rate=stream.sample_rate,
            channels=stream.channels,
            bit_depth=stream.bit_depth,
            lossless=stream.is_lossless,
        ),
        processing=_audio_copy(processing, channels, depth),
        sync=_audio_copy(sync, channels, 16) if sync else None,
        stream=_output_file(stream_copy, STREAM_MIME, "m4a"),
        peaks=_output_file(peaks, PEAKS_MIME, "json"),
        warnings=warnings,
    )
