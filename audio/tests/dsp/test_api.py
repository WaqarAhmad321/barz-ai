import json
from pathlib import Path

import numpy as np
import pytest
import soundfile
from fastapi.testclient import TestClient

from app.core.audio_files import write_flac
from app.core.ffmpeg import probe
from app.dsp.audio_io import read_audio, write_wav_float
from app.dsp.hashing import settings_hash
from app.dsp.meters import integrated_lufs, true_peak_dbtp
from app.dsp.models import ChainPlan, MixPlan, Sends
from app.dsp.plan import plan_hash
from app.dsp.resolve import master_plan, resolve_track
from tests.dsp.mixing import beat_plan, mix_plan, track
from tests.dsp.signals import SR, synthetic_beat, synthetic_vocal
from tests.helpers import GOLDEN_DIR, new_key

TAKE_S = 12.0
GOLDEN_ABS_TOLERANCE = 0.01
ENCODER_DEPENDENT_FIELDS = ("bytes", "sha256")


def take_audio() -> np.ndarray:
    return synthetic_vocal(TAKE_S, seed=3).audio * 0.5


def beat_audio() -> np.ndarray:
    return synthetic_beat(TAKE_S) * 0.7


def master_song() -> np.ndarray:
    return synthetic_beat(TAKE_S) * 0.3 + synthetic_vocal(TAKE_S, seed=4).audio * 0.2


def _store_flac(storage_dir: Path, audio: np.ndarray, kind: str, label: str, rate: int = SR) -> str:
    key = new_key(kind, "flac", label)
    path = storage_dir / key
    path.parent.mkdir(parents=True, exist_ok=True)
    write_flac(np.atleast_2d(audio).T.astype(np.float32), rate, path, 24)
    return key


def _plan() -> dict:
    plan = resolve_track("trap", "main").chain
    return json.loads(plan.model_dump_json())


def _chain_body(take_key: str, label: str = "dsp-stem", **changes: object) -> dict:
    plan = _plan()
    body = {
        "take_key": take_key,
        "variant": "processed",
        "range": None,
        "plan": plan,
        "plan_hash": plan_hash(ChainPlan.model_validate(plan)),
        "output": {
            "audio_key": new_key("render", "flac", f"{label}-audio"),
            "peaks_key": new_key("render", "json", f"{label}-peaks"),
        },
    }
    return body | changes


def _without_encoder_fields(value: object) -> object:
    """Output sizes and digests follow the FLAC and MP3 encoder builds, so they stay out."""
    if isinstance(value, dict):
        return {
            key: _without_encoder_fields(item)
            for key, item in value.items()
            if key not in ENCODER_DEPENDENT_FIELDS
        }
    if isinstance(value, list):
        return [_without_encoder_fields(item) for item in value]
    return value


def _assert_matches(expected: object, actual: object, path: str) -> None:
    if isinstance(expected, dict) and isinstance(actual, dict):
        assert expected.keys() == actual.keys(), path
        for key in expected:
            _assert_matches(expected[key], actual[key], f"{path}.{key}")
        return
    if isinstance(expected, list) and isinstance(actual, list):
        assert len(expected) == len(actual), path
        for index, (want, got) in enumerate(zip(expected, actual, strict=True)):
            _assert_matches(want, got, f"{path}[{index}]")
        return
    if isinstance(expected, int | float) and not isinstance(expected, bool):
        assert type(actual) in (int, float), path
        assert actual == pytest.approx(expected, abs=GOLDEN_ABS_TOLERANCE), path
        return
    assert actual == expected, path


def _golden(name: str, body: dict) -> None:
    """The response matches the committed golden file. Tests never write goldens; after an
    intended change, regenerate them with `uv run python -m tests.dsp.golden_responses`."""
    stored = json.loads((GOLDEN_DIR / f"{name}.json").read_text())
    _assert_matches(_without_encoder_fields(stored), _without_encoder_fields(body), name)


def _post(client: TestClient, path: str, body: dict, headers: dict[str, str]) -> dict:
    response = client.post(path, json=body, headers=headers)
    assert response.status_code == 200, response.text
    return response.json()


def test_version_lists_library_versions(client: TestClient, headers: dict[str, str]) -> None:
    response = client.get("/v1/dsp/version", headers=headers)
    assert response.status_code == 200
    body = response.json()
    assert {"dsp", "pedalboard", "noisereduce", "pyloudnorm", "numpy", "scipy", "soxr"} <= set(
        body["components"]
    )
    assert body["components"]["pedalboard"] == "0.9.26"
    assert "pedalboard=0.9.26" in body["dsp_version"]
    _golden("dsp_version", body)


@pytest.mark.parametrize(
    "path", ["/v1/dsp/version", "/v1/dsp/chain", "/v1/dsp/mix", "/v1/dsp/master"]
)
def test_missing_or_wrong_token_is_401(client: TestClient, path: str) -> None:
    method = client.get if path.endswith("version") else client.post
    for token in (None, "x" * 40):
        headers = {"X-Request-Id": "req-1"} | ({"X-Audio-Token": token} if token else {})
        response = (
            method(path, headers=headers)
            if method == client.get
            else method(path, headers=headers, json={})
        )
        assert response.status_code == 401
        assert response.json()["code"] == "unauthorized"


def test_chain_renders_a_stem(
    client: TestClient, headers: dict[str, str], take_key: str, storage_dir: Path
) -> None:
    body = _chain_body(take_key)
    result = _post(client, "/v1/dsp/chain", body, headers)
    assert result["sample_rate"] == SR
    assert result["channels"] == 1
    assert result["duration_ms"] == pytest.approx(TAKE_S * 1000)
    assert result["measurements"]["sample_peak_dbfs"] <= -1.0
    assert result["input_gain_db"] != 0
    assert result["stage_report"][0]["stage"] == "input"
    stem, rate = read_audio(storage_dir / body["output"]["audio_key"])
    assert rate == SR
    assert stem.shape == (1, round(TAKE_S * SR))
    peaks = json.loads((storage_dir / body["output"]["peaks_key"]).read_text())
    assert peaks["peaks_per_second"] == 100
    assert {item["key"] for item in result["outputs"]} == set(body["output"].values())
    assert result["plan_hash"] == body["plan_hash"] == plan_hash(ChainPlan(**body["plan"]))
    _golden("dsp_chain", result)


def test_chain_range_and_bypass(
    client: TestClient, headers: dict[str, str], take_key: str, storage_dir: Path
) -> None:
    ranged = _chain_body(take_key, "dsp-range", range={"start_ms": 3000, "end_ms": 9000})
    result = _post(client, "/v1/dsp/chain", ranged, headers)
    assert result["start_ms"] == 3000
    assert result["duration_ms"] == 6000
    bypass = _chain_body(take_key, "dsp-bypass", variant="bypass")
    raw = _post(client, "/v1/dsp/chain", bypass, headers)
    assert raw["stage_report"] == []
    assert raw["measurements"]["integrated_lufs"] == pytest.approx(
        raw["input_measurements"]["integrated_lufs"], abs=0.01
    )


def test_bad_body_and_bad_plan_are_rejected(
    client: TestClient, headers: dict[str, str], take_key: str
) -> None:
    body = _chain_body(take_key)
    body["plan"]["de_ess"]["depth_db"] = 40
    response = client.post("/v1/dsp/chain", json=body, headers=headers)
    assert response.status_code == 400
    assert response.json()["code"] == "invalid_request"
    assert any("de_ess" in field for field in response.json()["errors"])
    extra = _chain_body(take_key) | {"surprise": True}
    assert client.post("/v1/dsp/chain", json=extra, headers=headers).status_code == 400
    short = _chain_body(take_key, range={"start_ms": 0, "end_ms": 4000})
    assert client.post("/v1/dsp/chain", json=short, headers=headers).status_code == 400


@pytest.mark.parametrize("bad", [float("inf"), float("nan"), 1e12, 600_001])
def test_unbounded_times_are_400(
    client: TestClient, headers: dict[str, str], take_key: str, beat_key: str, bad: float
) -> None:
    body = _chain_body(take_key)
    body["plan"]["breath"] = {
        "enabled": True,
        "depth_db": 6.0,
        "regions": [{"start_ms": 0, "end_ms": bad}],
    }
    mix = _mix_body(take_key, beat_key, "dsp-bad-clip")
    mix["plan"]["tracks"][0]["clip"] = {"start_ms": 0, "end_ms": bad}
    json_headers = headers | {"Content-Type": "application/json"}
    for path, payload in (("/v1/dsp/chain", body), ("/v1/dsp/mix", mix)):
        response = client.post(path, content=json.dumps(payload), headers=json_headers)
        assert response.status_code == 400
        assert response.json()["code"] == "invalid_request"


def test_range_outside_the_take_is_invalid_range(
    client: TestClient, headers: dict[str, str], take_key: str
) -> None:
    body = _chain_body(take_key, range={"start_ms": 10_000, "end_ms": 20_000})
    response = client.post("/v1/dsp/chain", json=body, headers=headers)
    assert response.status_code == 422
    assert response.json()["code"] == "invalid_range"


def test_missing_input_and_traversal_keys(client: TestClient, headers: dict[str, str]) -> None:
    missing = _chain_body(new_key("take", "flac", "nope"))
    response = client.post("/v1/dsp/chain", json=missing, headers=headers)
    assert response.status_code == 404
    assert response.json()["code"] == "input_not_found"
    for bad in ("../../etc/passwd", "take/ab/../../../../etc/passwd", "/abs/path.flac"):
        response = client.post("/v1/dsp/chain", json=_chain_body(bad), headers=headers)
        assert response.status_code == 400
        assert response.json()["code"] == "invalid_storage_key"


def test_webm_opus_input_is_rejected(
    client: TestClient, headers: dict[str, str], storage_dir: Path
) -> None:
    key = new_key("take", "webm", "dsp-webm")
    path = storage_dir / key
    path.parent.mkdir(parents=True, exist_ok=True)
    path.write_bytes(b"\x1a\x45\xdf\xa3" + bytes(200))
    response = client.post("/v1/dsp/chain", json=_chain_body(key), headers=headers)
    assert response.status_code == 415
    assert response.json()["code"] == "unsupported_audio_format"
    assert "WebM" in response.json()["detail"]


def test_output_written_atomically(
    client: TestClient, headers: dict[str, str], take_key: str, storage_dir: Path
) -> None:
    body = _chain_body(take_key, "dsp-atomic")
    _post(client, "/v1/dsp/chain", body, headers)
    leftovers = [p for p in storage_dir.rglob("*") if p.name.startswith(".tmp-")]
    assert leftovers == []
    failing = _chain_body(take_key, "dsp-atomic-fail", range={"start_ms": 10_000, "end_ms": 20_000})
    client.post("/v1/dsp/chain", json=failing, headers=headers)
    assert not (storage_dir / failing["output"]["audio_key"]).exists()
    same = _chain_body(take_key, "dsp-same")
    same["output"]["audio_key"] = take_key
    assert client.post("/v1/dsp/chain", json=same, headers=headers).status_code == 400


@pytest.mark.parametrize("kind", ["take", "beat", "peaks", "analysis"])
def test_outputs_must_be_render_keys(
    client: TestClient, headers: dict[str, str], take_key: str, storage_dir: Path, kind: str
) -> None:
    body = _chain_body(take_key, f"dsp-kind-{kind}")
    body["output"]["peaks_key"] = new_key(kind, "json", f"dsp-kind-{kind}-peaks")
    response = client.post("/v1/dsp/chain", json=body, headers=headers)
    assert response.status_code == 400
    assert response.json()["code"] == "invalid_storage_key"
    assert not (storage_dir / body["output"]["audio_key"]).exists()
    assert not (storage_dir / body["output"]["peaks_key"]).exists()


@pytest.mark.parametrize(
    "bad",
    ["render/../take/ab/ab000000000000000000000000000000.json", "render/zz/ab0000.json"],
)
def test_bad_output_keys_fail_before_any_work(
    client: TestClient, headers: dict[str, str], take_key: str, storage_dir: Path, bad: str
) -> None:
    body = _chain_body(take_key, "dsp-bad-output")
    body["output"]["peaks_key"] = bad
    response = client.post("/v1/dsp/chain", json=body, headers=headers)
    assert response.status_code == 400
    assert response.json()["code"] == "invalid_storage_key"
    assert not (storage_dir / body["output"]["audio_key"]).exists()


def _render_stem(client: TestClient, headers: dict[str, str], take_key: str, label: str) -> str:
    body = _chain_body(take_key, label)
    _post(client, "/v1/dsp/chain", body, headers)
    return body["output"]["audio_key"]


def _mix_body(
    stem_key: str, beat_key: str, label: str, range_ms: tuple[int, int] | None = None
) -> dict:
    sends = Sends(reverb_db=-20.0, delay_db=-24.0)
    plan = mix_plan(
        [track(stem_key=stem_key, sends=sends, offset_ms=250.0)],
        beat=beat_plan("presence", key=beat_key),
        buses=None,
        range_ms=range_ms,
    )
    output = {
        "audio_key": new_key("render", "wav" if range_ms is None else "flac", f"{label}-audio"),
        "listen_key": new_key("render", "flac", f"{label}-listen") if range_ms is None else None,
        "peaks_key": new_key("render", "json", f"{label}-peaks"),
    }
    body = json.loads(plan.model_dump_json())
    return {"plan": body, "plan_hash": plan_hash(plan), "output": output}


def test_mix_full_and_range(
    client: TestClient,
    headers: dict[str, str],
    take_key: str,
    beat_key: str,
    storage_dir: Path,
) -> None:
    stem_key = _render_stem(client, headers, take_key, "dsp-mix-stem")
    full_body = _mix_body(stem_key, beat_key, "dsp-mix")
    full = _post(client, "/v1/dsp/mix", full_body, headers)
    work, rate = read_audio(storage_dir / full_body["output"]["audio_key"])
    assert rate == SR
    assert soundfile.info(storage_dir / full_body["output"]["audio_key"]).subtype == "FLOAT"
    listen, _ = read_audio(storage_dir / full_body["output"]["listen_key"])
    assert np.max(np.abs(listen)) <= 10 ** (-1 / 20) + 1e-6
    assert full["playback_gain_db"] <= 0
    assert full["beat_gain_db"] is not None
    assert full["delay_synced"] is True
    assert integrated_lufs(work, SR) == pytest.approx(
        full["measurements"]["integrated_lufs"], abs=0.01
    )
    _golden("dsp_mix", full)
    ranged_body = _mix_body(stem_key, beat_key, "dsp-mix-range", (4000, 10000))
    ranged = _post(client, "/v1/dsp/mix", ranged_body, headers)
    preview, _ = read_audio(storage_dir / ranged_body["output"]["audio_key"])
    restored = preview / 10 ** (ranged["playback_gain_db"] / 20)
    cut = work[:, 4 * SR : 10 * SR]
    residual = np.max(np.abs(restored - cut)) / np.max(np.abs(cut))
    assert 20 * np.log10(residual) <= -60


def _with_plan(body: dict, plan: dict) -> dict:
    return body | {"plan": plan, "plan_hash": plan_hash(MixPlan.model_validate(plan))}


def test_mix_preview_reuses_staging_only_for_its_own_inputs(
    client: TestClient,
    headers: dict[str, str],
    take_key: str,
    beat_key: str,
    storage_dir: Path,
) -> None:
    stem_key = _render_stem(client, headers, take_key, "dsp-staging-stem")
    full_body = _mix_body(stem_key, beat_key, "dsp-staging")
    staging = _post(client, "/v1/dsp/mix", full_body, headers)["staging"]
    work, _ = read_audio(storage_dir / full_body["output"]["audio_key"])
    preview_body = _mix_body(stem_key, beat_key, "dsp-staging-preview", (4000, 10000))
    preview_plan = preview_body["plan"] | {"staging": staging}
    preview = _post(client, "/v1/dsp/mix", _with_plan(preview_body, preview_plan), headers)
    assert preview["staging"] == staging
    audio, _ = read_audio(storage_dir / preview_body["output"]["audio_key"])
    restored = audio / 10 ** (preview["playback_gain_db"] / 20)
    cut = work[:, 4 * SR : 10 * SR]
    assert 20 * np.log10(np.max(np.abs(restored - cut)) / np.max(np.abs(cut))) <= -60

    stale_body = _mix_body(stem_key, beat_key, "dsp-staging-stale", (4000, 10000))
    trimmed = json.loads(json.dumps(preview_plan))
    trimmed["tracks"][0]["gain_trim_db"] = 3.0
    response = client.post("/v1/dsp/mix", json=_with_plan(stale_body, trimmed), headers=headers)
    assert response.status_code == 422
    assert response.json()["code"] == "staging_stale"
    assert not (storage_dir / stale_body["output"]["audio_key"]).exists()

    full_plan = full_body["plan"] | {"staging": staging}
    response = client.post("/v1/dsp/mix", json=full_body | {"plan": full_plan}, headers=headers)
    assert response.status_code == 400
    assert response.json()["code"] == "invalid_request"


def test_mix_without_listen_key_for_full_render_is_rejected(
    client: TestClient, headers: dict[str, str], take_key: str, beat_key: str
) -> None:
    body = _mix_body(take_key, beat_key, "dsp-mix-bad")
    body["output"]["listen_key"] = None
    assert client.post("/v1/dsp/mix", json=body, headers=headers).status_code == 400


def _store_mix(storage_dir: Path, audio: np.ndarray, label: str) -> str:
    key = new_key("render", "wav", label)
    path = storage_dir / key
    path.parent.mkdir(parents=True, exist_ok=True)
    write_wav_float(path, audio, SR)
    return key


def _master_body(mix_key: str, label: str, mp3: bool) -> dict:
    plan = json.loads(master_plan("streaming").model_dump_json())
    return {
        "mix_key": mix_key,
        "plan": plan,
        "plan_hash": settings_hash(plan),
        "tags": {"title": "Raat Ki Baat", "artist": "Waqar"},
        "output": {
            "wav_key": new_key("render", "wav", f"{label}-wav"),
            "mp3_key": new_key("render", "mp3", f"{label}-mp3") if mp3 else None,
            "peaks_key": new_key("render", "json", f"{label}-peaks"),
        },
    }


def test_master_writes_wav_and_mp3(
    client: TestClient, headers: dict[str, str], storage_dir: Path
) -> None:
    body = _master_body(
        _store_mix(storage_dir, master_song(), "dsp-master-mix"), "dsp-master", mp3=True
    )
    result = _post(client, "/v1/dsp/master", body, headers)
    assert result["sample_rate"] == 44100
    assert result["master_result"]["target_reached"] is True
    info = soundfile.info(storage_dir / body["output"]["wav_key"])
    assert (info.samplerate, info.subtype) == (44100, "PCM_24")
    wav, _ = read_audio(storage_dir / body["output"]["wav_key"])
    assert integrated_lufs(wav, 44100) == pytest.approx(-14.0, abs=0.5)
    assert true_peak_dbtp(wav) <= -1.0
    assert result["mp3"]["true_peak_dbtp"] <= -0.1
    probed = probe(storage_dir / body["output"]["mp3_key"])
    assert probed.audio is not None
    assert (probed.audio.codec, probed.audio.sample_rate, probed.audio.channels) == (
        "mp3",
        44100,
        2,
    )
    with soundfile.SoundFile(storage_dir / body["output"]["wav_key"]) as tagged:
        assert (tagged.title, tagged.artist) == ("Raat Ki Baat", "Waqar")
    mp3_bytes = (storage_dir / body["output"]["mp3_key"]).read_bytes()
    assert mp3_bytes[:4] == b"ID3\x04"
    assert b"TIT2" in mp3_bytes[:512]
    assert b"Raat Ki Baat" in mp3_bytes[:512]
    assert b"TPE1" in mp3_bytes[:512]
    _golden("dsp_master", result)


def test_mp3_decoded_true_peak(
    client: TestClient, headers: dict[str, str], storage_dir: Path
) -> None:
    song = synthetic_beat(TAKE_S) * 0.5
    body = _master_body(_store_mix(storage_dir, song, "dsp-mp3-mix"), "dsp-mp3", mp3=True)
    body["plan"]["ceiling_dbtp"] = -0.5
    body["plan_hash"] = settings_hash(body["plan"])
    result = _post(client, "/v1/dsp/master", body, headers)
    assert result["mp3"]["true_peak_dbtp"] <= -0.1


def test_silent_mix_master_is_422(
    client: TestClient, headers: dict[str, str], storage_dir: Path
) -> None:
    body = _master_body(
        _store_mix(storage_dir, np.zeros((2, SR * 6)), "dsp-silent"), "dsp-silent", False
    )
    response = client.post("/v1/dsp/master", json=body, headers=headers)
    assert response.status_code == 422
    assert response.json()["code"] == "silent_input"
    assert response.json()["detail"].startswith("The mix is silent")
