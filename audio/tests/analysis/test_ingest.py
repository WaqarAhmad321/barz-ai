import json
import math
import subprocess
from pathlib import Path

import numpy as np
import pytest
import soundfile as sf
from fastapi.testclient import TestClient

from app.core.settings import Settings
from tests.fixtures import synth
from tests.helpers import ingest_outputs, post, store
from tests.memory import measure_call

ROUTE = "/v1/ingest/audio"
FRAMES_PER_MS = 48


def _source(tmp_path: Path, seconds: float = 4.0, sr: int = 48_000) -> Path:
    x = synth.tone(440, seconds, 0.3, sr) + synth.white_noise(seconds, 0.01, sr=sr)
    return synth.write_wav(tmp_path / "source.wav", x, sr)


def _ingest(
    client: TestClient,
    headers: dict[str, str],
    storage_dir: Path,
    source: Path,
    subject: str = "take",
) -> dict:
    body = {
        "subject": subject,
        "input_key": store(storage_dir, source, subject),
        "outputs": ingest_outputs(subject),
    }
    return post(client, ROUTE, body, headers)


def _problem(client: TestClient, headers: dict[str, str], body: dict) -> tuple[int, str]:
    response = client.post(ROUTE, json=body, headers=headers)
    assert response.headers["content-type"].startswith("application/problem+json")
    return response.status_code, response.json()["code"]


def _click_at_1s(tmp_path: Path) -> Path:
    x = synth.silence(4.0)
    impulse = np.zeros(48, dtype=np.float32)
    impulse[0] = 0.9
    synth.place(x, impulse, 1.0)
    return synth.write_wav(tmp_path / "click.wav", x)


def _first_click_ms(path: Path) -> float:
    samples, sr = sf.read(path, dtype="float32", always_2d=True)
    envelope = np.abs(samples[:, 0])
    return float(np.argmax(envelope > 0.5 * envelope.max()) * 1000 / sr)


CONTAINERS = {
    "wav": (),
    "aif": (),
    "flac": (),
    "mp3": ("-c:a", "libmp3lame", "-b:a", "192k"),
    "m4a": ("-c:a", "aac", "-b:a", "128k"),
    "mp4": ("-c:a", "aac", "-b:a", "128k", "-f", "mp4"),
    "ogg": ("-c:a", "libvorbis"),
    "opus": ("-c:a", "libopus"),
    "webm": ("-c:a", "libopus"),
    "aac": ("-c:a", "aac", "-f", "adts"),
}


@pytest.mark.parametrize("ext", sorted(CONTAINERS))
def test_every_allowed_container_ingests(
    client: TestClient, headers: dict[str, str], storage_dir: Path, tmp_path: Path, ext: str
) -> None:
    source = synth.ffmpeg_encode(_source(tmp_path), tmp_path / f"in.{ext}", *CONTAINERS[ext])
    result = _ingest(client, headers, storage_dir, source)
    processing = storage_dir / result["processing"]["key"]
    info = sf.info(processing)
    assert info.samplerate == 48_000
    assert info.channels == 1
    assert result["frames"] == info.frames
    assert abs(result["duration_ms"] - info.frames / FRAMES_PER_MS) <= 1
    assert abs(result["duration_ms"] - 4000) <= 60
    if ext in {"wav", "aif", "flac"}:
        assert abs(result["duration_ms"] - 4000) <= 1
    peaks = json.loads((storage_dir / result["peaks"]["key"]).read_text())
    assert len(peaks["data"]) == math.ceil(info.frames / 480)
    assert peaks["peaks_per_second"] == 100
    assert result["stream"]["mime"] == "audio/mp4"
    assert (storage_dir / result["stream"]["key"]).stat().st_size == result["stream"]["bytes"]


def test_24_bit_source_is_kept_with_a_16_bit_sync_copy(
    client: TestClient, headers: dict[str, str], storage_dir: Path, tmp_path: Path
) -> None:
    x = synth.tone(1000, 3.5, 0.25)
    source = synth.write_wav(tmp_path / "hi.wav", x, subtype="PCM_24")
    result = _ingest(client, headers, storage_dir, source)
    assert result["original"]["bit_depth"] == 24
    assert result["processing"]["bit_depth"] == 24
    assert sf.info(storage_dir / result["processing"]["key"]).subtype == "PCM_24"
    kept, _ = sf.read(storage_dir / result["processing"]["key"], dtype="float64")
    original, _ = sf.read(source, dtype="float64")
    assert np.max(np.abs(kept - original)) <= 1 / 2**23
    assert result["sync"]["bit_depth"] == 16
    assert sf.info(storage_dir / result["sync"]["key"]).subtype == "PCM_16"


def test_float_source_becomes_24_bit(
    client: TestClient, headers: dict[str, str], storage_dir: Path, tmp_path: Path
) -> None:
    source = synth.write_wav(tmp_path / "f.wav", synth.tone(500, 3.5, 0.3), subtype="FLOAT")
    result = _ingest(client, headers, storage_dir, source)
    assert result["processing"]["bit_depth"] == 24
    assert result["sync"] is not None


def test_16_bit_source_is_dithered_without_a_sync_copy(
    client: TestClient, headers: dict[str, str], storage_dir: Path, tmp_path: Path
) -> None:
    quiet = synth.tone(1000, 3.5, 2.0 / 32768)
    source = synth.write_wav(tmp_path / "lo.wav", quiet, subtype="FLOAT")
    mp3 = synth.ffmpeg_encode(source, tmp_path / "lo.mp3", "-c:a", "libmp3lame", "-b:a", "320k")
    result = _ingest(client, headers, storage_dir, mp3)
    assert result["processing"]["bit_depth"] == 16
    assert result["sync"] is None
    decoded, _ = sf.read(storage_dir / result["processing"]["key"], dtype="int16")
    steady = decoded[48_000:96_000]
    assert len(np.unique(steady)) > 3
    assert np.abs(steady).max() <= 6


def test_lossy_ingest_keeps_a_click_within_1_ms(
    client: TestClient, headers: dict[str, str], storage_dir: Path, tmp_path: Path
) -> None:
    source = _click_at_1s(tmp_path)
    for ext, args in (("mp3", CONTAINERS["mp3"]), ("m4a", CONTAINERS["m4a"])):
        encoded = synth.ffmpeg_encode(source, tmp_path / f"click.{ext}", *args)
        result = _ingest(client, headers, storage_dir, encoded)
        position = _first_click_ms(storage_dir / result["processing"]["key"])
        assert abs(position - 1000.0) <= 1.0, ext


def test_take_keeps_the_louder_channel_when_the_other_is_silent(
    client: TestClient, headers: dict[str, str], storage_dir: Path, tmp_path: Path
) -> None:
    voice = synth.tone(300, 4.0, 0.3)
    stereo = np.stack([voice, voice * synth.db_to_amp(-45)], axis=1)
    source = synth.write_wav(tmp_path / "st.wav", stereo)
    result = _ingest(client, headers, storage_dir, source)
    assert "silent_channel_dropped" in result["warnings"]
    kept, _ = sf.read(storage_dir / result["processing"]["key"], dtype="float32")
    assert np.max(np.abs(kept - voice)) < 2e-4


def test_take_averages_channels_of_similar_level(
    client: TestClient, headers: dict[str, str], storage_dir: Path, tmp_path: Path
) -> None:
    left, right = synth.tone(300, 4.0, 0.3), synth.tone(300, 4.0, 0.1)
    source = synth.write_wav(tmp_path / "st.wav", np.stack([left, right], axis=1))
    result = _ingest(client, headers, storage_dir, source)
    assert "silent_channel_dropped" not in result["warnings"]
    kept, _ = sf.read(storage_dir / result["processing"]["key"], dtype="float32")
    assert np.max(np.abs(kept - (left + right) / 2)) < 2e-4


def test_beat_keeps_two_of_four_channels(
    client: TestClient, headers: dict[str, str], storage_dir: Path, tmp_path: Path
) -> None:
    channels = [synth.tone(f, 11.0, 0.2) for f in (200, 300, 400, 500)]
    source = synth.write_wav(tmp_path / "quad.wav", np.stack(channels, axis=1))
    result = _ingest(client, headers, storage_dir, source, subject="beat")
    assert result["channels"] == 2
    assert result["original"]["channels"] == 4
    kept, _ = sf.read(storage_dir / result["processing"]["key"], dtype="float32")
    assert np.max(np.abs(kept[:, 1] - channels[1])) < 2e-4


def test_resampled_source_counts_working_samples(
    client: TestClient, headers: dict[str, str], storage_dir: Path, tmp_path: Path
) -> None:
    source = _source(tmp_path, seconds=5.0, sr=22_050)
    result = _ingest(client, headers, storage_dir, source)
    assert result["original"]["sample_rate"] == 22_050
    assert result["frames"] == 240_000
    assert result["duration_ms"] == 5000
    assert "low_sample_rate" in result["warnings"]


def test_warnings_for_clipped_and_silent_sources(
    client: TestClient, headers: dict[str, str], storage_dir: Path, tmp_path: Path
) -> None:
    clipped = np.clip(synth.tone(200, 4.0, 1.5), -1.0, 1.0)
    result = _ingest(client, headers, storage_dir, synth.write_wav(tmp_path / "c.wav", clipped))
    assert "clipped_source" in result["warnings"]
    quiet = synth.white_noise(4.0, 1e-5)
    result = _ingest(client, headers, storage_dir, synth.write_wav(tmp_path / "q.wav", quiet))
    assert "mostly_silent" in result["warnings"]


def test_mediarecorder_webm_without_duration_or_cues(
    client: TestClient, headers: dict[str, str], storage_dir: Path, tmp_path: Path
) -> None:
    source = _source(tmp_path, seconds=6.0)
    streamed = subprocess.run(
        [
            "ffmpeg",
            "-nostdin",
            "-v",
            "error",
            "-i",
            str(source),
            "-c:a",
            "libopus",
            "-f",
            "webm",
            "-live",
            "1",
            "-cluster_time_limit",
            "1000",
            "pipe:1",
        ],
        capture_output=True,
        check=True,
    ).stdout
    webm = tmp_path / "rec.webm"
    webm.write_bytes(streamed)
    report = subprocess.run(
        ["ffprobe", "-v", "error", "-of", "json", "-show_format", str(webm)],
        capture_output=True,
        check=True,
    ).stdout
    assert "duration" not in json.loads(report)["format"]
    result = _ingest(client, headers, storage_dir, webm)
    assert abs(result["duration_ms"] - 6000) <= 30


def test_playlists_and_concat_lists_are_refused(
    client: TestClient, headers: dict[str, str], storage_dir: Path, tmp_path: Path
) -> None:
    victim = store(storage_dir, _source(tmp_path))
    playlist = tmp_path / "evil.mp3"
    playlist.write_text(f"#EXTM3U\n#EXTINF:4,\nfile:{storage_dir / victim}\n#EXT-X-ENDLIST\n")
    concat = tmp_path / "evil.wav"
    concat.write_text(f"ffconcat version 1.0\nfile '{storage_dir / victim}'\n")
    for disguised in (playlist, concat):
        body = {
            "subject": "take",
            "input_key": store(storage_dir, disguised),
            "outputs": ingest_outputs("take"),
        }
        assert _problem(client, headers, body) == (415, "unsupported_audio_format")


def test_video_only_mp4_has_no_audio_stream(
    client: TestClient, headers: dict[str, str], storage_dir: Path, tmp_path: Path
) -> None:
    video = tmp_path / "video.mp4"
    subprocess.run(
        [
            "ffmpeg",
            "-nostdin",
            "-v",
            "error",
            "-f",
            "lavfi",
            "-i",
            "testsrc=duration=4:size=64x64:rate=10",
            "-c:v",
            "mpeg4",
            str(video),
        ],
        check=True,
    )
    body = {
        "subject": "take",
        "input_key": store(storage_dir, video),
        "outputs": ingest_outputs("take"),
    }
    assert _problem(client, headers, body) == (422, "no_audio_stream")


def test_truncated_flac_is_unreadable_and_leaves_no_copies(
    client: TestClient, headers: dict[str, str], storage_dir: Path, tmp_path: Path
) -> None:
    flac = synth.ffmpeg_encode(_source(tmp_path, seconds=8.0), tmp_path / "t.flac")
    truncated = tmp_path / "cut.flac"
    truncated.write_bytes(flac.read_bytes()[: flac.stat().st_size // 2])
    outputs = ingest_outputs("take")
    body = {"subject": "take", "input_key": store(storage_dir, truncated), "outputs": outputs}
    assert _problem(client, headers, body) == (422, "audio_unreadable")
    assert not any((storage_dir / key).exists() for key in outputs.values())


def _silent_flac(path: Path, seconds: float, rate: int, layout: str) -> Path:
    subprocess.run(
        [
            "ffmpeg",
            "-nostdin",
            "-v",
            "error",
            "-f",
            "lavfi",
            "-i",
            f"anullsrc=r={rate}:cl={layout}",
            "-t",
            str(seconds),
            "-c:a",
            "flac",
            str(path),
        ],
        check=True,
    )
    return path


def test_fifteen_minute_silent_flac_is_out_of_range_with_bounded_memory(
    settings: Settings, headers: dict[str, str], storage_dir: Path, tmp_path: Path
) -> None:
    source = _silent_flac(tmp_path / "long.flac", 900, 48_000, "stereo")
    assert source.stat().st_size < 5_000_000
    outputs = ingest_outputs("take")
    body = {"subject": "take", "input_key": store(storage_dir, source), "outputs": outputs}
    call = measure_call(settings, ROUTE, body, headers)
    assert (call.status, call.body["code"]) == (422, "duration_out_of_range")
    assert "longer than 10 min" in call.body["detail"]
    assert call.growth_mib < 300
    assert not any((storage_dir / key).exists() for key in outputs.values())


def test_tiny_file_that_decodes_past_the_budget_is_refused_with_bounded_memory(
    settings: Settings, headers: dict[str, str], storage_dir: Path, tmp_path: Path
) -> None:
    source = _silent_flac(tmp_path / "wide.flac", 45, 384_000, "7.1")
    assert source.stat().st_size < 2_000_000
    body = {
        "subject": "beat",
        "input_key": store(storage_dir, source),
        "outputs": ingest_outputs("beat"),
    }
    call = measure_call(settings, ROUTE, body, headers)
    assert (call.status, call.body["code"]) == (415, "unsupported_audio_format")
    assert call.growth_mib < 600


@pytest.mark.parametrize(("channels", "rate"), [(9, 48_000), (1, 768_000)])
def test_too_many_channels_or_too_high_a_rate_is_refused(
    client: TestClient,
    headers: dict[str, str],
    storage_dir: Path,
    tmp_path: Path,
    channels: int,
    rate: int,
) -> None:
    source = tmp_path / "wide.wav"
    sf.write(source, np.zeros((rate // 10, channels), dtype=np.float32), rate, subtype="PCM_16")
    body = {
        "subject": "take",
        "input_key": store(storage_dir, source),
        "outputs": ingest_outputs("take"),
    }
    assert _problem(client, headers, body) == (415, "unsupported_audio_format")


def test_slightly_damaged_mp3_still_decodes(
    client: TestClient, headers: dict[str, str], storage_dir: Path, tmp_path: Path
) -> None:
    mp3 = synth.ffmpeg_encode(
        _source(tmp_path, seconds=8.0), tmp_path / "in.mp3", "-c:a", "libmp3lame", "-b:a", "192k"
    )
    data = bytearray(mp3.read_bytes())
    for offset in (len(data) // 3, len(data) // 2, 2 * len(data) // 3):
        data[offset : offset + 40] = bytes(b ^ 0xFF for b in data[offset : offset + 40])
    damaged = tmp_path / "damaged.mp3"
    damaged.write_bytes(bytes(data))
    result = _ingest(client, headers, storage_dir, damaged)
    assert abs(result["duration_ms"] - 8000) <= 300


@pytest.mark.parametrize(("subject", "seconds"), [("take", 2.5), ("beat", 9.0)])
def test_duration_out_of_range_leaves_no_copies(
    client: TestClient,
    headers: dict[str, str],
    storage_dir: Path,
    tmp_path: Path,
    subject: str,
    seconds: float,
) -> None:
    outputs = ingest_outputs(subject)
    body = {
        "subject": subject,
        "input_key": store(storage_dir, _source(tmp_path, seconds=seconds), subject),
        "outputs": outputs,
    }
    assert _problem(client, headers, body) == (422, "duration_out_of_range")
    assert not any((storage_dir / key).exists() for key in outputs.values())


def test_key_errors(
    client: TestClient, headers: dict[str, str], storage_dir: Path, tmp_path: Path
) -> None:
    good_input = store(storage_dir, _source(tmp_path))
    escaping = {
        "subject": "take",
        "input_key": "../../etc/passwd",
        "outputs": ingest_outputs("take"),
    }
    assert _problem(client, headers, escaping) == (400, "invalid_storage_key")
    bad_output = {**ingest_outputs("take"), "peaks": "/etc/cron.d/job.json"}
    body = {"subject": "take", "input_key": good_input, "outputs": bad_output}
    assert _problem(client, headers, body) == (400, "invalid_storage_key")
    missing = {
        "subject": "take",
        "input_key": ingest_outputs("take")["processing"],
        "outputs": ingest_outputs("take"),
    }
    assert _problem(client, headers, missing) == (404, "input_not_found")
    wrong_ext = {**ingest_outputs("take"), "stream": ingest_outputs("take")["peaks"]}
    body = {"subject": "take", "input_key": good_input, "outputs": wrong_ext}
    assert _problem(client, headers, body) == (400, "invalid_request")
    same = ingest_outputs("take")
    same["sync"] = same["processing"]
    body = {"subject": "take", "input_key": good_input, "outputs": same}
    assert _problem(client, headers, body) == (400, "invalid_request")
    extra = {"subject": "take", "input_key": good_input, "outputs": ingest_outputs("take"), "x": 1}
    assert _problem(client, headers, extra) == (400, "invalid_request")
