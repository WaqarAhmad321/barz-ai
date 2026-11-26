"""File renders behind /v1/dsp/*: read inputs, run the pure engine, write outputs atomically."""

from collections.abc import Callable
from pathlib import Path

import numpy as np
import soundfile

from app.core.audio_files import peaks_document, quantize_24, write_flac_output, write_json_output
from app.core.context import CallContext
from app.core.errors import ErrorCode, ServiceError
from app.core.ffmpeg import decode_to_float, encode_from_float, probe
from app.core.storage import WrittenFile, sha256_file
from app.dsp.audio_io import conform, read_audio, resample, write_wav_float
from app.dsp.chain import render_bypass, render_chain
from app.dsp.errors import DspError, DspErrorCode
from app.dsp.filters import Audio, db_to_gain
from app.dsp.hashing import settings_hash
from app.dsp.master import master
from app.dsp.meters import measure, noise_floor_dbfs, sibilance_ratio_db, true_peak_dbtp
from app.dsp.mix import MixInputs, render_mix
from app.dsp.models import (
    ChainRequest,
    ChainResponse,
    ExportTags,
    MasterRequest,
    MasterResponse,
    MixRequest,
    MixResponse,
    Mp3Result,
    OutputFile,
    VocalMeasurements,
)
from app.dsp.range import RenderWindow, full_window, range_window
from app.dsp.timeline import SESSION_RATE_HZ, ms_to_samples, samples_to_ms
from app.dsp.version import dsp_version

MAX_INPUT_S = 600.0
FLAC_BITS = 24
CHAIN_PREROLL_S = 3.0
MP3_CEILING_DBTP = -0.1
MP3_TRIM_MARGIN_DB = 0.1
MAX_MP3_ENCODES = 3
MP3_CODEC_ARGS = [
    "-c:a",
    "libmp3lame",
    "-b:a",
    "320k",
    "-fflags",
    "+bitexact",
    "-flags:a",
    "+bitexact",
    "-map_metadata",
    "-1",
    "-id3v2_version",
    "4",
]
ENCODE_TIMEOUT_CAP_S = 120.0


def _file(written: WrittenFile) -> OutputFile:
    return OutputFile(key=written.key, bytes=written.bytes, sha256=written.sha256)


def _frames(x: Audio) -> Audio:
    return np.ascontiguousarray(np.atleast_2d(x).T.astype(np.float32))


def _read(ctx: CallContext, key: str) -> tuple[Audio, int]:
    data, rate = read_audio(ctx.storage.input_path(key))
    if data.shape[-1] > MAX_INPUT_S * rate:
        raise ServiceError(ErrorCode.DURATION_OUT_OF_RANGE, "DSP inputs are limited to 10 minutes.")
    return data, rate


def _write_flac(ctx: CallContext, key: str, x: Audio, rate: int) -> OutputFile:
    return _file(write_flac_output(ctx.storage, key, _frames(x), rate, FLAC_BITS))


def _write_peaks(ctx: CallContext, key: str, x: Audio, rate: int) -> OutputFile:
    return _file(write_json_output(ctx.storage, key, peaks_document(_frames(x), rate)))


def _write_with(ctx: CallContext, key: str, writer: Callable[[Path], None]) -> OutputFile:
    with ctx.storage.atomic_output(key) as temp:
        writer(temp)
        written = OutputFile(key=key, bytes=temp.stat().st_size, sha256=sha256_file(temp))
    return written


def _vocal_measurements(x: Audio) -> VocalMeasurements:
    base = measure(x, SESSION_RATE_HZ).model_dump()
    return VocalMeasurements(
        **base,
        noise_floor_dbfs=noise_floor_dbfs(x, SESSION_RATE_HZ),
        sibilance_ratio_db=sibilance_ratio_db(x, SESSION_RATE_HZ),
    )


def _chain_window(request: ChainRequest, length: int) -> RenderWindow:
    if request.range is None:
        return full_window(length)
    start, end = ms_to_samples(request.range.start_ms), ms_to_samples(request.range.end_ms)
    if end > length:
        raise DspError(
            DspErrorCode.INVALID_RANGE,
            f"The range ends at {request.range.end_ms} ms but the take is "
            f"{round(samples_to_ms(length))} ms long. Choose a range inside the take.",
        )
    return range_window(start, end, length, CHAIN_PREROLL_S)


def chain_hash(request: ChainRequest) -> str:
    return settings_hash(request.model_dump(mode="json", exclude={"output"}))


def run_chain(ctx: CallContext, request: ChainRequest) -> ChainResponse:
    with ctx.step("read"):
        raw, rate = _read(ctx, request.take_key)
        take = conform(raw, rate, 1)[0]
    window = _chain_window(request, take.size)
    with ctx.step("render"):
        if request.variant == "bypass":
            audio, report, actions, gain = render_bypass(take, window), [], [], 0.0
        else:
            result = render_chain(take, request.plan, window)
            audio, report, actions, gain = (
                result.audio,
                result.stage_report,
                result.actions,
                result.input_gain_db,
            )
    with ctx.step("measure"):
        before = _vocal_measurements(window.trim(window.cut(take)))
        after = _vocal_measurements(audio)
    with ctx.step("write"):
        outputs = [
            _write_flac(ctx, request.output.audio_key, audio, SESSION_RATE_HZ),
            _write_peaks(ctx, request.output.peaks_key, audio, SESSION_RATE_HZ),
        ]
    ctx.log(dsp_kind="chain", input_duration_ms=round(samples_to_ms(take.size)))
    return ChainResponse(
        dsp_version=dsp_version(),
        plan_hash=chain_hash(request),
        variant=request.variant,
        sample_rate=SESSION_RATE_HZ,
        channels=audio.shape[0],
        start_ms=round(samples_to_ms(window.start), 3),
        duration_ms=round(samples_to_ms(window.length), 3),
        measurements=after,
        input_measurements=before,
        input_gain_db=round(gain, 3),
        stage_report=report,
        actions=actions,
        outputs=outputs,
    )


def _stem(ctx: CallContext, key: str) -> Audio:
    data, rate = _read(ctx, key)
    channels = 1 if data.shape[0] == 1 else 2
    return conform(data, rate, channels)


def mix_hash(request: MixRequest) -> str:
    return settings_hash(request.plan.model_dump(mode="json"))


def run_mix(ctx: CallContext, request: MixRequest) -> MixResponse:
    plan = request.plan
    with ctx.step("read"):
        stems: dict[str, Audio] = {}
        loaded: dict[str, Audio] = {}
        for track in plan.tracks:
            if track.stem_key not in loaded:
                loaded[track.stem_key] = _stem(ctx, track.stem_key)
            stems[track.id] = loaded[track.stem_key]
        beat = None
        if plan.beat.key is not None:
            beat_data, beat_rate = _read(ctx, plan.beat.key)
            beat = conform(beat_data, beat_rate, 2)
    with ctx.step("render"):
        result = render_mix(plan, MixInputs(stems, beat))
    with ctx.step("measure"):
        measurements = measure(result.audio, SESSION_RATE_HZ)
    listen = result.audio * db_to_gain(result.playback_gain_db)
    with ctx.step("write"):
        listen_key = request.output.listen_key
        if listen_key is not None:
            outputs = [
                _write_with(
                    ctx,
                    request.output.audio_key,
                    lambda path: write_wav_float(path, result.audio, SESSION_RATE_HZ),
                ),
                _write_flac(ctx, listen_key, listen, SESSION_RATE_HZ),
            ]
        else:
            outputs = [_write_flac(ctx, request.output.audio_key, listen, SESSION_RATE_HZ)]
        outputs.append(_write_peaks(ctx, request.output.peaks_key, listen, SESSION_RATE_HZ))
    ctx.log(
        dsp_kind="mix",
        tracks=len(plan.tracks),
        input_duration_ms=round(samples_to_ms(result.length)),
    )
    return MixResponse(
        dsp_version=dsp_version(),
        plan_hash=mix_hash(request),
        variant=plan.variant,
        sample_rate=SESSION_RATE_HZ,
        channels=2,
        start_ms=round(samples_to_ms(result.window.start), 3),
        duration_ms=round(samples_to_ms(result.window.length), 3),
        measurements=measurements,
        playback_gain_db=result.playback_gain_db,
        beat_gain_db=result.beat_gain_db,
        track_gains=result.track_gains,
        delay_time_ms=round(result.delay_time_s * 1000.0, 3),
        delay_synced=result.delay_synced,
        stage_report=result.stage_report,
        outputs=outputs,
    )


def write_wav24(path: Path, x: Audio, rate: int, tags: ExportTags) -> None:
    frames = _frames(x)
    with soundfile.SoundFile(
        path, "w", rate, frames.shape[1], subtype="PCM_24", format="WAV"
    ) as handle:
        handle.title = tags.title
        if tags.artist is not None:
            handle.artist = tags.artist
        handle.write(quantize_24(frames))


def mp3_codec_args(tags: ExportTags) -> list[str]:
    metadata = ["-metadata", f"title={tags.title}"]
    if tags.artist is not None:
        metadata += ["-metadata", f"artist={tags.artist}"]
    return [*MP3_CODEC_ARGS, *metadata]


def _encode_mp3(
    ctx: CallContext, key: str, x: Audio, rate: int, tags: ExportTags
) -> tuple[OutputFile, Mp3Result]:
    trim_db = 0.0
    encodes = 0
    while True:
        encodes += 1
        with ctx.storage.atomic_output(key) as temp:
            encode_from_float(
                _frames(x * db_to_gain(-trim_db)),
                rate,
                temp,
                codec_args=mp3_codec_args(tags),
                container="mp3",
                timeout_s=ctx.timeout_s(ENCODE_TIMEOUT_CAP_S),
            )
            decoded = decode_to_float(
                temp, probe(temp), timeout_s=ctx.timeout_s(ENCODE_TIMEOUT_CAP_S)
            )
            peak = true_peak_dbtp(np.asarray(decoded, dtype=np.float64).T)
            if peak is None or peak <= MP3_CEILING_DBTP or encodes >= MAX_MP3_ENCODES:
                written = OutputFile(key=key, bytes=temp.stat().st_size, sha256=sha256_file(temp))
                break
        trim_db += peak - MP3_CEILING_DBTP + MP3_TRIM_MARGIN_DB
    rounded = None if peak is None else round(peak, 3)
    return written, Mp3Result(true_peak_dbtp=rounded, trim_db=round(trim_db, 3), encodes=encodes)


def master_hash(request: MasterRequest) -> str:
    return settings_hash(request.model_dump(mode="json", exclude={"output"}))


def run_master(ctx: CallContext, request: MasterRequest) -> MasterResponse:
    plan = request.plan
    with ctx.step("read"):
        data, rate = _read(ctx, request.mix_key)
        mix = resample(conform(data, rate, 2), SESSION_RATE_HZ, plan.output_rate)
    with ctx.step("master"):
        rendered = master(mix, plan, plan.output_rate)
    with ctx.step("measure"):
        measurements = measure(rendered.audio, plan.output_rate)
    with ctx.step("write"):
        outputs = [
            _write_with(
                ctx,
                request.output.wav_key,
                lambda path: write_wav24(path, rendered.audio, plan.output_rate, request.tags),
            ),
            _write_peaks(ctx, request.output.peaks_key, rendered.audio, plan.output_rate),
        ]
    mp3 = None
    if request.output.mp3_key is not None:
        with ctx.step("encode"):
            written, mp3 = _encode_mp3(
                ctx, request.output.mp3_key, rendered.audio, plan.output_rate, request.tags
            )
        outputs.append(written)
    ctx.log(dsp_kind="master", passes=rendered.result.passes)
    return MasterResponse(
        dsp_version=dsp_version(),
        plan_hash=master_hash(request),
        sample_rate=plan.output_rate,
        channels=rendered.audio.shape[0],
        duration_ms=round(rendered.audio.shape[-1] * 1000.0 / plan.output_rate, 3),
        measurements=measurements,
        master_result=rendered.result,
        stage_report=rendered.stage_report,
        mp3=mp3,
        outputs=outputs,
    )
