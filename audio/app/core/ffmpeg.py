import json
import logging
import shutil
import subprocess
from dataclasses import dataclass
from functools import cache
from pathlib import Path

import numpy as np

from app.core.errors import ErrorCode, ServiceError
from app.core.logging import log_event

logger = logging.getLogger(__name__)

ALLOWED_DEMUXERS = ("wav", "aiff", "flac", "mp3", "mov", "ogg", "matroska", "aac")
SAFE_INPUT_ARGS = (
    "-protocol_whitelist",
    "file,pipe",
    "-format_whitelist",
    ",".join(ALLOWED_DEMUXERS),
)
COMMON_ARGS = ("-nostdin", "-hide_banner", "-loglevel", "error")
STDERR_LOG_BYTES = 8192
LOSSLESS_CODECS = frozenset({"flac", "alac", "wavpack", "tta", "ape", "truehd", "mlp"})
DEFAULT_PROBE_TIMEOUT_S = 30.0
DEFAULT_CODEC_TIMEOUT_S = 180.0


@dataclass(frozen=True)
class AudioStream:
    codec: str
    sample_rate: int
    channels: int
    bit_depth: int | None
    is_float_pcm: bool
    is_lossless: bool


@dataclass(frozen=True)
class Probe:
    demuxer: str
    format_name: str
    audio: AudioStream | None


def ffmpeg_available() -> bool:
    return shutil.which("ffmpeg") is not None and shutil.which("ffprobe") is not None


@cache
def ffmpeg_version() -> str | None:
    if not ffmpeg_available():
        return None
    result = subprocess.run(
        ["ffmpeg", "-hide_banner", "-version"],  # noqa: S607
        capture_output=True,
        timeout=DEFAULT_PROBE_TIMEOUT_S,
        check=False,
    )
    first_line = result.stdout.decode(errors="replace").splitlines()[:1]
    return first_line[0].removeprefix("ffmpeg version ").split(" ")[0] if first_line else None


def _log_stderr(event: str, stderr: bytes, returncode: int) -> None:
    log_event(
        logger,
        event,
        returncode=returncode,
        stderr=stderr[:STDERR_LOG_BYTES].decode(errors="replace"),
    )


def _run(args: list[str], *, timeout_s: float, stdin: bytes | None = None) -> tuple[int, bytes]:
    try:
        result = subprocess.run(  # noqa: S603
            args,
            input=stdin,
            capture_output=True,
            timeout=timeout_s,
            check=False,
        )
    except subprocess.TimeoutExpired as exc:
        _log_stderr("ffmpeg_timeout", exc.stderr or b"", -1)
        raise ServiceError(
            ErrorCode.DEADLINE_EXCEEDED, "Audio decoding or encoding ran out of time."
        ) from None
    if result.returncode != 0:
        _log_stderr("ffmpeg_failed", result.stderr, result.returncode)
    return result.returncode, result.stdout


def _input_url(path: Path) -> str:
    return f"file:{path.resolve()}"


def _allowed_demuxer(format_name: str) -> str | None:
    names = format_name.split(",")
    return next((name for name in ALLOWED_DEMUXERS if name in names), None)


def _bit_depth(stream: dict[str, object]) -> int | None:
    for field in ("bits_per_raw_sample", "bits_per_sample"):
        raw = stream.get(field)
        if isinstance(raw, str | int) and str(raw).isdigit() and int(raw) > 0:
            return int(raw)
    return None


def _audio_stream(stream: dict[str, object]) -> AudioStream:
    codec = str(stream.get("codec_name", "unknown"))
    is_pcm = codec.startswith("pcm_")
    is_float_pcm = codec.startswith(("pcm_f32", "pcm_f64"))
    lossless = is_pcm or codec in LOSSLESS_CODECS
    return AudioStream(
        codec=codec,
        sample_rate=int(str(stream.get("sample_rate", "0")) or 0),
        channels=int(str(stream.get("channels", "0")) or 0),
        bit_depth=_bit_depth(stream) if lossless else None,
        is_float_pcm=is_float_pcm,
        is_lossless=lossless,
    )


def probe(path: Path, *, timeout_s: float = DEFAULT_PROBE_TIMEOUT_S) -> Probe:
    args = [
        "ffprobe",
        *COMMON_ARGS[1:],
        *SAFE_INPUT_ARGS,
        "-of",
        "json",
        "-show_format",
        "-show_streams",
        _input_url(path),
    ]
    returncode, stdout = _run(args, timeout_s=timeout_s)
    unsupported = ServiceError(
        ErrorCode.UNSUPPORTED_AUDIO_FORMAT,
        "The file is not an audio container this service reads "
        "(WAV, AIFF, FLAC, MP3, MP4/M4A, Ogg, WebM/Matroska or AAC).",
    )
    if returncode != 0:
        raise unsupported
    report = json.loads(stdout or b"{}")
    format_name = str(report.get("format", {}).get("format_name", ""))
    demuxer = _allowed_demuxer(format_name)
    if demuxer is None:
        raise unsupported
    streams = [s for s in report.get("streams", []) if s.get("codec_type") == "audio"]
    audio = _audio_stream(streams[0]) if streams else None
    return Probe(demuxer=demuxer, format_name=format_name, audio=audio)


def decode_to_float(
    path: Path, probed: Probe, *, timeout_s: float = DEFAULT_CODEC_TIMEOUT_S
) -> np.ndarray:
    """Decodes the first audio stream at its own rate to float32, shaped (frames, channels)."""
    if probed.audio is None or probed.audio.channels < 1:
        raise ServiceError(ErrorCode.NO_AUDIO_STREAM, "The file has no audio stream.")
    args = [
        "ffmpeg",
        *COMMON_ARGS,
        "-xerror",
        *SAFE_INPUT_ARGS,
        "-f",
        probed.demuxer,
        "-i",
        _input_url(path),
        "-map",
        "0:a:0",
        "-vn",
        "-sn",
        "-dn",
        "-f",
        "f32le",
        "-acodec",
        "pcm_f32le",
        "pipe:1",
    ]
    returncode, stdout = _run(args, timeout_s=timeout_s)
    if returncode != 0:
        raise ServiceError(
            ErrorCode.AUDIO_UNREADABLE, "The audio stream could not be decoded completely."
        )
    samples = np.frombuffer(stdout, dtype="<f4")
    channels = probed.audio.channels
    usable = samples.size - samples.size % channels
    return samples[:usable].reshape(-1, channels).astype(np.float32, copy=True)


def encode_from_float(
    samples: np.ndarray,
    sample_rate: int,
    output: Path,
    *,
    codec_args: list[str],
    container: str,
    timeout_s: float = DEFAULT_CODEC_TIMEOUT_S,
) -> None:
    """Encodes float32 (frames, channels) samples piped to ffmpeg into `output`."""
    frames = np.ascontiguousarray(samples, dtype="<f4")
    channels = 1 if frames.ndim == 1 else frames.shape[1]
    args = [
        "ffmpeg",
        *COMMON_ARGS,
        "-y",
        "-protocol_whitelist",
        "file,pipe",
        "-f",
        "f32le",
        "-ar",
        str(sample_rate),
        "-ac",
        str(channels),
        "-i",
        "pipe:0",
        *codec_args,
        "-f",
        container,
        _input_url(output),
    ]
    returncode, _ = _run(args, timeout_s=timeout_s, stdin=frames.tobytes())
    if returncode != 0:
        raise ServiceError(ErrorCode.INTERNAL_ERROR, "Encoding an output copy failed.")
