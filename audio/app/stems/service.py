import logging

import numpy as np
import soxr

from app.analysis.models import OutputFile
from app.core.audio_files import peaks_document, read_audio, write_flac_output, write_json_output
from app.core.context import CallContext
from app.core.errors import ErrorCode, ServiceError
from app.core.ffmpeg import decode_to_float, probe
from app.core.storage import WrittenFile, require_distinct_keys, validate_key
from app.stems import remote, separator
from app.stems.models import (
    STEM_NAMES,
    MixdownRequest,
    MixdownResponse,
    SplitRequest,
    SplitResponse,
    SplitStems,
    StemFiles,
)

logger = logging.getLogger(__name__)

STEM_KIND = "stem"
OUTPUT_SAMPLE_RATE = 48_000
OUTPUT_BIT_DEPTH = 16
DECODE_SLACK_S = 1.0
MIN_SECONDS = 1.0
MS = 1000
# About 2.5 GiB at the 360 s cap (ADR 0015); always over the per-call budget, so a CPU split holds
# the host's heavy-memory lock and two of them never run at once on one host.
SPLIT_GROWTH_MIB = 2560.0
PEAK_CEILING_DBFS = -1.0
FLAC_MIME = "audio/flac"
JSON_MIME = "application/json"


def require_stem_outputs(inputs: list[str], outputs: list[str]) -> None:
    """Writes go only to well-formed `stem` keys, checked before any work."""
    for key in outputs:
        validate_key(key)
        if key.split("/", 1)[0] != STEM_KIND:
            raise ServiceError(
                ErrorCode.INVALID_STORAGE_KEY,
                f"Output key '{key[:80]}' is not a {STEM_KIND} key.",
            )
    require_distinct_keys(inputs, outputs)


def _output_file(written: WrittenFile, mime: str, ext: str) -> OutputFile:
    return OutputFile(
        key=written.key, bytes=written.bytes, sha256=written.sha256, mime=mime, ext=ext
    )


def _to_model_input(samples: np.ndarray, sample_rate: int) -> np.ndarray:
    """(frames, channels) at any rate to (2, frames) at the model's rate: mono is doubled and
    anything past two channels is dropped."""
    stereo = np.repeat(samples, 2, axis=1) if samples.shape[1] == 1 else samples[:, :2]
    if sample_rate != separator.MODEL_SAMPLE_RATE:
        stereo = soxr.resample(stereo, sample_rate, separator.MODEL_SAMPLE_RATE)
    return np.ascontiguousarray(np.asarray(stereo, dtype=np.float32).T)


def _from_model_output(stem: np.ndarray) -> np.ndarray:
    resampled = soxr.resample(
        np.ascontiguousarray(stem.T), separator.MODEL_SAMPLE_RATE, OUTPUT_SAMPLE_RATE
    )
    return np.asarray(resampled, dtype=np.float32)


def _decode_capped(ctx: CallContext, body: SplitRequest) -> tuple[np.ndarray, int]:
    path = ctx.storage.input_path(body.input_key)
    probed = probe(path)
    samples = decode_to_float(path, probed, max_seconds=body.max_duration_s + DECODE_SLACK_S)
    sample_rate = probed.audio.sample_rate if probed.audio is not None else 0
    seconds = samples.shape[0] / sample_rate
    if seconds > body.max_duration_s:
        raise ServiceError(
            ErrorCode.TOO_LONG, f"The audio is longer than {body.max_duration_s} seconds."
        )
    if seconds < MIN_SECONDS:
        raise ServiceError(ErrorCode.DURATION_OUT_OF_RANGE, "The audio is shorter than one second.")
    return samples, sample_rate


def _separate_on_gpu(ctx: CallContext, model_input: np.ndarray) -> dict[str, np.ndarray] | None:
    """None when no GPU splitter is configured or it failed; the CPU then does the split."""
    gpu = remote.make_remote_separator(ctx.settings)
    if gpu is None:
        return None
    audio_s = model_input.shape[1] / separator.MODEL_SAMPLE_RATE
    timeout_s = ctx.timeout_s(remote.remote_timeout_s(ctx.deadline.remaining_s(), audio_s))
    try:
        with ctx.step("separate_remote"):
            return gpu.separate(model_input, timeout_s)
    except remote.RemoteSeparationError as error:
        logger.warning(
            "stems_remote_failed",
            extra={
                "fields": {
                    "reason": error.reason,
                    "status": error.status,
                    "detail": error.detail,
                    "fallback": "cpu",
                }
            },
        )
        return None


def _separate(ctx: CallContext, model_input: np.ndarray) -> dict[str, np.ndarray]:
    separated = _separate_on_gpu(ctx, model_input)
    if separated is not None:
        ctx.log(separated_on="gpu")
        return separated
    ctx.log(separated_on="cpu")
    with ctx.memory(SPLIT_GROWTH_MIB):
        engine = separator.make_separator(ctx.settings.audio_threads_per_worker)
        with ctx.step("separate"):
            return engine.separate(model_input)


def split_stems(ctx: CallContext, body: SplitRequest) -> SplitResponse:
    outputs = {name: getattr(body.outputs, name) for name in STEM_NAMES}
    keys = [key for stem in outputs.values() for key in (stem.audio, stem.peaks)]
    require_stem_outputs([body.input_key], keys)
    with ctx.heavy():
        with ctx.step("decode"):
            samples, sample_rate = _decode_capped(ctx, body)
        model_input = _to_model_input(samples, sample_rate)
        del samples
        separated = _separate(ctx, model_input)
        files: dict[str, StemFiles] = {}
        duration_ms = 0
        with ctx.step("write"):
            for name, target in outputs.items():
                stem = _from_model_output(separated[name])
                duration_ms = round(stem.shape[0] * MS / OUTPUT_SAMPLE_RATE)
                audio = write_flac_output(
                    ctx.storage, target.audio, stem, OUTPUT_SAMPLE_RATE, OUTPUT_BIT_DEPTH
                )
                peaks = write_json_output(
                    ctx.storage, target.peaks, peaks_document(stem, OUTPUT_SAMPLE_RATE)
                )
                files[name] = StemFiles(
                    audio=_output_file(audio, FLAC_MIME, "flac"),
                    peaks=_output_file(peaks, JSON_MIME, "json"),
                )
    ctx.log(duration_ms=duration_ms, outcome="split")
    return SplitResponse(
        model=separator.MODEL_NAME,
        duration_ms=duration_ms,
        sample_rate=OUTPUT_SAMPLE_RATE,
        stems=SplitStems(**files),
    )


def _read_stems(ctx: CallContext, keys: list[str]) -> tuple[list[np.ndarray], int]:
    stems: list[np.ndarray] = []
    rates: set[int] = set()
    for key in keys:
        samples, rate = read_audio(ctx.storage.input_path(key))
        stems.append(samples)
        rates.add(rate)
    if len(rates) != 1 or len({stem.shape[1] for stem in stems}) != 1:
        raise ServiceError(
            ErrorCode.INVALID_REQUEST,
            "Every stem in a mixdown must share one sample rate and channel count.",
        )
    return stems, rates.pop()


def mixdown_stems(ctx: CallContext, body: MixdownRequest) -> MixdownResponse:
    require_stem_outputs(body.input_keys, [body.output_key])
    if len(set(body.input_keys)) != len(body.input_keys):
        raise ServiceError(ErrorCode.INVALID_REQUEST, "Each stem may appear once in a mixdown.")
    with ctx.heavy("render"):
        stems, sample_rate = _read_stems(ctx, body.input_keys)
        mixed = np.zeros((max(stem.shape[0] for stem in stems), stems[0].shape[1]), np.float32)
        for stem in stems:
            mixed[: stem.shape[0]] += stem
        peak = float(np.max(np.abs(mixed))) if mixed.size else 0.0
        ceiling = 10 ** (PEAK_CEILING_DBFS / 20)
        gain = ceiling / peak if peak > ceiling else 1.0
        mixed *= np.float32(gain)
        written = write_flac_output(
            ctx.storage, body.output_key, mixed, sample_rate, OUTPUT_BIT_DEPTH
        )
    return MixdownResponse(
        output=_output_file(written, FLAC_MIME, "flac"),
        duration_ms=round(mixed.shape[0] * MS / sample_rate),
        gain_db=round(20 * float(np.log10(gain)), 2),
    )
