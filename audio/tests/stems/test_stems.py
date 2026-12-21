from pathlib import Path

import numpy as np
import pytest
import soundfile as sf
from fastapi.testclient import TestClient

from app.stems import separator
from app.stems.models import STEM_NAMES
from tests.helpers import new_key, store

SPLIT = "/v1/stems/split"
MIXDOWN = "/v1/stems/mixdown"
INPUT_RATE = 44_100
OUTPUT_RATE = 48_000
# A stem's share of the input, so each fake stem is a known, distinct signal.
STEM_GAIN = {"vocals": 0.5, "drums": 0.25, "bass": 0.15, "other": 0.1}


class StubSeparator:
    """Stands in for Demucs: each stem is the input scaled by its STEM_GAIN."""

    sample_rate = INPUT_RATE

    def __init__(self) -> None:
        self.inputs: list[np.ndarray] = []

    def separate(self, stereo: np.ndarray) -> dict[str, np.ndarray]:
        self.inputs.append(stereo)
        return {name: stereo * np.float32(gain) for name, gain in STEM_GAIN.items()}


@pytest.fixture
def stub(monkeypatch: pytest.MonkeyPatch) -> StubSeparator:
    fake = StubSeparator()
    monkeypatch.setattr(separator, "make_separator", lambda _threads: fake)
    return fake


def tone_wav(folder: Path, seconds: float, channels: int = 2, rate: int = INPUT_RATE) -> Path:
    t = np.arange(int(seconds * rate)) / rate
    wave = (0.8 * np.sin(2 * np.pi * 220 * t)).astype(np.float32)
    path = folder / f"tone-{seconds}-{channels}.wav"
    sf.write(path, np.stack([wave] * channels, axis=1), rate, subtype="FLOAT")
    return path


def split_body(input_key: str, max_duration_s: int = 360) -> dict:
    return {
        "input_key": input_key,
        "max_duration_s": max_duration_s,
        "outputs": {
            name: {"audio": new_key("stem", "flac"), "peaks": new_key("stem", "json")}
            for name in STEM_NAMES
        },
    }


def test_split_writes_four_stems_at_48k_with_peaks(
    client: TestClient,
    headers: dict[str, str],
    storage_dir: Path,
    tmp_path: Path,
    stub: StubSeparator,
) -> None:
    key = store(storage_dir, tone_wav(tmp_path, 2.0), kind="take")
    body = split_body(key)
    response = client.post(SPLIT, json=body, headers=headers)
    assert response.status_code == 200, response.text
    answer = response.json()
    assert answer["model"] == "htdemucs"
    assert answer["sample_rate"] == OUTPUT_RATE
    # Resampling 2 s from 44.1 to 48 kHz keeps the length to within a sample.
    assert answer["duration_ms"] == 2000
    assert stub.inputs[0].shape == (2, 2 * INPUT_RATE)
    for name, gain in STEM_GAIN.items():
        stem = answer["stems"][name]
        assert stem["audio"]["key"] == body["outputs"][name]["audio"]
        samples, rate = sf.read(storage_dir / stem["audio"]["key"], dtype="float32")
        assert rate == OUTPUT_RATE
        assert samples.shape == (2 * OUTPUT_RATE, 2)
        # 16-bit dither and resampling ripple stay well under 1% of full scale.
        assert np.max(np.abs(samples)) == pytest.approx(0.8 * gain, abs=0.01)
        peaks = (storage_dir / stem["peaks"]["key"]).read_text()
        assert '"peaks_per_second":100' in peaks


def test_split_doubles_a_mono_input(
    client: TestClient,
    headers: dict[str, str],
    storage_dir: Path,
    tmp_path: Path,
    stub: StubSeparator,
) -> None:
    key = store(storage_dir, tone_wav(tmp_path, 1.5, channels=1, rate=OUTPUT_RATE), kind="take")
    response = client.post(SPLIT, json=split_body(key), headers=headers)
    assert response.status_code == 200, response.text
    model_input = stub.inputs[0]
    assert model_input.shape[0] == 2
    np.testing.assert_array_equal(model_input[0], model_input[1])


def test_split_refuses_audio_over_the_cap_before_separating(
    client: TestClient,
    headers: dict[str, str],
    storage_dir: Path,
    tmp_path: Path,
    stub: StubSeparator,
) -> None:
    key = store(storage_dir, tone_wav(tmp_path, 3.0), kind="beat")
    body = split_body(key, max_duration_s=2)
    response = client.post(SPLIT, json=body, headers=headers)
    assert response.status_code == 422
    assert response.json()["code"] == "too_long"
    assert stub.inputs == []
    assert not (storage_dir / body["outputs"]["vocals"]["audio"]).exists()


def test_split_writes_only_stem_keys(
    client: TestClient,
    headers: dict[str, str],
    storage_dir: Path,
    tmp_path: Path,
    stub: StubSeparator,
) -> None:
    key = store(storage_dir, tone_wav(tmp_path, 1.5), kind="take")
    body = split_body(key)
    body["outputs"]["vocals"]["audio"] = new_key("take", "flac")
    response = client.post(SPLIT, json=body, headers=headers)
    assert response.status_code == 400
    assert response.json()["code"] == "invalid_storage_key"
    assert stub.inputs == []


def test_split_answers_busy_while_the_worker_is_running_a_heavy_call(
    client: TestClient,
    headers: dict[str, str],
    storage_dir: Path,
    tmp_path: Path,
    stub: StubSeparator,
) -> None:
    key = store(storage_dir, tone_wav(tmp_path, 1.5), kind="take")
    with client.app.state.limiter.slot():  # type: ignore[attr-defined]
        response = client.post(SPLIT, json=split_body(key), headers=headers)
    assert response.status_code == 503
    assert response.json()["code"] == "busy"
    assert response.headers["Retry-After"] == "5"


def test_split_and_mixdown_need_the_token(client: TestClient, headers: dict[str, str]) -> None:
    for path in (SPLIT, MIXDOWN):
        response = client.post(path, json={}, headers={"X-Request-Id": headers["X-Request-Id"]})
        assert response.status_code == 401


def write_stem(storage_dir: Path, samples: np.ndarray, rate: int = OUTPUT_RATE) -> str:
    key = new_key("stem", "flac")
    target = storage_dir / key
    target.parent.mkdir(parents=True, exist_ok=True)
    sf.write(target, samples, rate, format="FLAC", subtype="PCM_24")
    return key


def test_mixdown_sums_stems_and_keeps_the_peak_under_minus_one_dbfs(
    client: TestClient, headers: dict[str, str], storage_dir: Path
) -> None:
    frames = OUTPUT_RATE
    loud = np.full((frames, 2), 0.6, dtype=np.float32)
    keys = [write_stem(storage_dir, loud) for _ in range(3)]
    output_key = new_key("stem", "flac")
    response = client.post(
        MIXDOWN, json={"input_keys": keys, "output_key": output_key}, headers=headers
    )
    assert response.status_code == 200, response.text
    answer = response.json()
    mixed, rate = sf.read(storage_dir / output_key, dtype="float32")
    assert rate == OUTPUT_RATE
    assert answer["duration_ms"] == 1000
    # 1.8 summed, scaled to -1 dBFS (0.891): a gain of 20*log10(0.891/1.8) = -6.11 dB.
    assert answer["gain_db"] == pytest.approx(-6.11, abs=0.01)
    assert np.max(np.abs(mixed)) == pytest.approx(0.891, abs=0.002)


def test_mixdown_leaves_a_quiet_sum_untouched(
    client: TestClient, headers: dict[str, str], storage_dir: Path
) -> None:
    quiet = np.full((OUTPUT_RATE // 2, 2), 0.1, dtype=np.float32)
    keys = [write_stem(storage_dir, quiet), write_stem(storage_dir, quiet)]
    output_key = new_key("stem", "flac")
    answer = client.post(
        MIXDOWN, json={"input_keys": keys, "output_key": output_key}, headers=headers
    ).json()
    assert answer["gain_db"] == 0.0
    mixed, _ = sf.read(storage_dir / output_key, dtype="float32")
    assert float(np.max(mixed)) == pytest.approx(0.2, abs=0.001)


def test_mixdown_refuses_mismatched_rates_and_repeated_stems(
    client: TestClient, headers: dict[str, str], storage_dir: Path
) -> None:
    a = write_stem(storage_dir, np.zeros((4800, 2), dtype=np.float32))
    b = write_stem(storage_dir, np.zeros((4410, 2), dtype=np.float32), rate=44_100)
    for keys in ([a, b], [a, a]):
        response = client.post(
            MIXDOWN,
            json={"input_keys": keys, "output_key": new_key("stem", "flac")},
            headers=headers,
        )
        assert response.status_code == 400
        assert response.json()["code"] == "invalid_request"
