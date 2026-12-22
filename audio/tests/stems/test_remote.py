import subprocess
import sys
import threading
import time
from collections.abc import Callable, Iterator
from pathlib import Path

import numpy as np
import pytest
import soundfile as sf
import uvicorn
from fastapi import Request, Response
from fastapi.responses import RedirectResponse
from fastapi.testclient import TestClient
from pydantic import ValidationError

from app.analysis.runtime import AnalysisModels
from app.core import memory
from app.core.settings import Settings
from app.main import create_app
from app.stems import remote, wire
from app.stems.gpu_service import create_gpu_service
from app.stems.separator import MODEL_SAMPLE_RATE, DemucsSeparator
from tests.helpers import store
from tests.stems.helpers import SPLIT, STEM_GAIN, StubSeparator, split_body, tone_wav

TOKEN_ID = "wk-test"
TOKEN_SECRET = "ws-test-secret"
RESULT_PATH = "/result"
SONG_S = 2.0
HTDEMUCS_WEIGHTS = "955717e8-8726e21a.th"

Answer = Callable[[Request], Response]

LOCK_HOLDER = """
import fcntl, sys, time
handle = open(sys.argv[1], "a")
fcntl.flock(handle, fcntl.LOCK_EX)
print("locked", flush=True)
time.sleep(60)
"""


class FakeModal:
    """The real GPU service on a local port, behind the token check Modal's proxy does. Setting
    `answer` replaces the service's reply; `redirect` makes it answer 303 to a result URL first."""

    def __init__(self) -> None:
        self.gpu: StubSeparator | DemucsSeparator = StubSeparator()
        self.url = ""
        self.requests: list[tuple[str, str]] = []
        self.answer: Answer | None = None
        self.redirect = False
        self._kept: tuple[bytes, dict[str, str]] = (b"", {})
        self.api = create_gpu_service(lambda stereo: self.gpu.separate(stereo), "stub")
        self.api.middleware("http")(self._proxy)

    async def _proxy(self, request: Request, call_next: Callable) -> Response:
        self.requests.append((request.method, request.url.path))
        presented = (request.headers.get("Modal-Key"), request.headers.get("Modal-Secret"))
        if presented != (TOKEN_ID, TOKEN_SECRET):
            return Response("modal-http: invalid credentials", status_code=401)
        if request.url.path == RESULT_PATH:
            content, headers = self._kept
            return Response(content, headers=headers)
        if self.answer is not None:
            return self.answer(request)
        response = await call_next(request)
        if not self.redirect:
            return response
        content = b"".join([chunk async for chunk in response.body_iterator])
        self._kept = (content, dict(response.headers))
        return RedirectResponse(f"{RESULT_PATH}?call=1", status_code=303)


@pytest.fixture
def modal() -> Iterator[FakeModal]:
    fake = FakeModal()
    server = uvicorn.Server(uvicorn.Config(fake.api, port=0, log_config=None))
    thread = threading.Thread(target=server.run, daemon=True)
    thread.start()
    while not server.started:
        time.sleep(0.01)
    port = server.servers[0].sockets[0].getsockname()[1]
    fake.url = f"http://127.0.0.1:{port}"
    yield fake
    server.should_exit = True
    server.force_exit = True
    thread.join()


def client_with(settings: Settings, **stems: object) -> TestClient:
    configured = Settings(**{**settings.model_dump(), **stems})
    return TestClient(create_app(configured, load_models=lambda _: AnalysisModels()))


@pytest.fixture
def gpu_client(settings: Settings, modal: FakeModal) -> Iterator[TestClient]:
    with client_with(
        settings,
        stems_remote_url=modal.url,
        stems_remote_token_id=TOKEN_ID,
        stems_remote_token_secret=TOKEN_SECRET,
    ) as client:
        yield client


@pytest.fixture
def song(storage_dir: Path, tmp_path: Path) -> str:
    return store(storage_dir, tone_wav(tmp_path, SONG_S), kind="beat")


@pytest.fixture
def held_memory_lock(tmp_path: Path, monkeypatch: pytest.MonkeyPatch) -> Iterator[None]:
    """Another worker holds the host's heavy-memory lock, and nobody waits long for it."""
    path = tmp_path / "heavy-memory.lock"
    monkeypatch.setattr(memory, "HEAVY_MEMORY_LOCK", path)
    monkeypatch.setattr(memory, "ADMISSION_WAIT_S", 0.1)
    holder = subprocess.Popen(
        [sys.executable, "-c", LOCK_HOLDER, str(path)], stdout=subprocess.PIPE, text=True
    )
    assert holder.stdout is not None
    assert holder.stdout.readline().strip() == "locked"
    yield
    holder.kill()
    holder.wait()


def stems_on_disk(storage_dir: Path, answer: dict) -> dict[str, np.ndarray]:
    return {
        name: sf.read(storage_dir / files["audio"]["key"], dtype="float32")[0]
        for name, files in answer["stems"].items()
    }


def without_files(answer: dict) -> dict:
    return {
        **answer,
        "stems": {
            name: {role: sorted(file) for role, file in files.items()}
            for name, files in answer["stems"].items()
        },
    }


def test_a_gpu_split_gives_the_same_stems_as_a_cpu_split(
    client: TestClient,
    gpu_client: TestClient,
    headers: dict[str, str],
    storage_dir: Path,
    song: str,
    modal: FakeModal,
    stub: StubSeparator,
) -> None:
    on_gpu = gpu_client.post(SPLIT, json=split_body(song), headers=headers)
    assert on_gpu.status_code == 200, on_gpu.text
    assert len(modal.gpu.inputs) == 1
    assert stub.inputs == []

    on_cpu = client.post(SPLIT, json=split_body(song), headers=headers)
    assert on_cpu.status_code == 200, on_cpu.text
    assert len(modal.gpu.inputs) == 1
    assert len(stub.inputs) == 1

    assert without_files(on_gpu.json()) == without_files(on_cpu.json())
    # Two 16-bit trips over the wire stay within a few 16-bit steps.
    np.testing.assert_allclose(modal.gpu.inputs[0], stub.inputs[0], atol=1e-4)
    cpu_stems = stems_on_disk(storage_dir, on_cpu.json())
    for name, stem in stems_on_disk(storage_dir, on_gpu.json()).items():
        assert stem.shape == cpu_stems[name].shape
        np.testing.assert_allclose(stem, cpu_stems[name], atol=3e-4)


@pytest.mark.usefixtures("held_memory_lock")
def test_a_gpu_split_runs_while_another_worker_holds_the_memory_lock(
    gpu_client: TestClient, headers: dict[str, str], song: str, stub: StubSeparator
) -> None:
    response = gpu_client.post(SPLIT, json=split_body(song), headers=headers)
    assert response.status_code == 200, response.text
    assert stub.inputs == []


@pytest.mark.usefixtures("held_memory_lock")
def test_a_fallback_split_takes_the_memory_lock(
    gpu_client: TestClient,
    headers: dict[str, str],
    song: str,
    modal: FakeModal,
    stub: StubSeparator,
) -> None:
    modal.answer = lambda _: Response("no", status_code=500)
    response = gpu_client.post(SPLIT, json=split_body(song), headers=headers)
    assert response.status_code == 503
    assert response.json()["code"] == "busy"
    assert stub.inputs == []


@pytest.mark.usefixtures("held_memory_lock")
def test_an_unconfigured_split_takes_the_memory_lock(
    client: TestClient, headers: dict[str, str], song: str, stub: StubSeparator
) -> None:
    response = client.post(SPLIT, json=split_body(song), headers=headers)
    assert response.status_code == 503
    assert response.json()["code"] == "busy"
    assert stub.inputs == []


def test_a_long_gpu_split_follows_modals_redirect_to_the_result(
    gpu_client: TestClient,
    headers: dict[str, str],
    song: str,
    modal: FakeModal,
    stub: StubSeparator,
) -> None:
    modal.redirect = True
    response = gpu_client.post(SPLIT, json=split_body(song), headers=headers)
    assert response.status_code == 200, response.text
    assert modal.requests == [("POST", wire.SEPARATE_PATH), ("GET", RESULT_PATH)]
    assert stub.inputs == []


def flac_answer(channels: int, names: str) -> Answer:
    flac = wire.encode(np.zeros((channels, 100), np.float32), MODEL_SAMPLE_RATE)
    headers = {wire.SCALE_HEADER: "1.0", wire.STEMS_HEADER: names}
    return lambda _: Response(flac.data, headers=headers)


@pytest.mark.parametrize(
    ("answer", "reason", "status"),
    [
        (lambda _: Response("spend limit reached", status_code=429), "http_error", 429),
        (lambda _: Response("modal-http: forbidden", status_code=403), "unauthorized", 403),
        (lambda _: Response("not audio"), "invalid_response", None),
        (flac_answer(8, "vocals,drums,bass,other"), "invalid_response", None),
        (flac_answer(4, "vocals,drums"), "invalid_response", None),
        (lambda _: RedirectResponse("https://elsewhere.test/", 303), "invalid_response", None),
    ],
)
def test_a_failed_gpu_split_falls_back_to_the_cpu(
    gpu_client: TestClient,
    headers: dict[str, str],
    song: str,
    modal: FakeModal,
    stub: StubSeparator,
    caplog: pytest.LogCaptureFixture,
    answer: Answer,
    reason: str,
    status: int | None,
) -> None:
    modal.answer = answer
    response = gpu_client.post(SPLIT, json=split_body(song), headers=headers)
    assert response.status_code == 200, response.text
    assert len(stub.inputs) == 1
    [record] = [r for r in caplog.records if r.getMessage() == "stems_remote_failed"]
    assert record.levelname == "WARNING"
    fields = record.fields  # type: ignore[attr-defined]
    assert (fields["reason"], fields["status"]) == (reason, status)


def test_a_wrong_token_falls_back_without_logging_it(
    settings: Settings,
    headers: dict[str, str],
    song: str,
    modal: FakeModal,
    stub: StubSeparator,
    capsys: pytest.CaptureFixture[str],
) -> None:
    with client_with(
        settings,
        stems_remote_url=modal.url,
        stems_remote_token_id=TOKEN_ID,
        stems_remote_token_secret="ws-wrong-secret",
    ) as client:
        response = client.post(SPLIT, json=split_body(song), headers=headers)
    assert response.status_code == 200, response.text
    assert modal.gpu.inputs == []
    assert len(stub.inputs) == 1
    logged = capsys.readouterr().out
    assert '"reason": "unauthorized"' in logged
    assert "ws-wrong-secret" not in logged


def test_an_unreachable_gpu_falls_back(
    settings: Settings, headers: dict[str, str], song: str, stub: StubSeparator
) -> None:
    with client_with(
        settings,
        stems_remote_url="http://127.0.0.1:1",
        stems_remote_token_id=TOKEN_ID,
        stems_remote_token_secret=TOKEN_SECRET,
    ) as client:
        response = client.post(SPLIT, json=split_body(song), headers=headers)
    assert response.status_code == 200, response.text
    assert len(stub.inputs) == 1


def test_a_slow_gpu_times_out_and_falls_back(
    gpu_client: TestClient,
    headers: dict[str, str],
    song: str,
    modal: FakeModal,
    stub: StubSeparator,
    monkeypatch: pytest.MonkeyPatch,
    caplog: pytest.LogCaptureFixture,
) -> None:
    timeout_s = 0.3
    monkeypatch.setattr(remote, "REMOTE_TIMEOUT_S", timeout_s)
    released = threading.Event()

    def separate_slowly(_: np.ndarray) -> dict[str, np.ndarray]:
        released.wait(10)
        return {}

    monkeypatch.setattr(modal.gpu, "separate", separate_slowly)
    started = time.perf_counter()
    response = gpu_client.post(SPLIT, json=split_body(song), headers=headers)
    elapsed = time.perf_counter() - started
    released.set()
    assert response.status_code == 200, response.text
    assert timeout_s <= elapsed < 5
    assert len(stub.inputs) == 1
    [record] = [r for r in caplog.records if r.getMessage() == "stems_remote_failed"]
    assert record.fields["reason"] == "timeout"  # type: ignore[attr-defined]


@pytest.mark.parametrize(
    ("remaining_s", "audio_s", "expected_s"),
    [
        (None, 180, 240),
        # The server's 18-minute call: a 6-minute song needs 600 s on the CPU, so 480 s are spare.
        (1080, 360, 240),
        # 1080 - (60 + 1.5 * 600) leaves 120 s.
        (1080, 600, 120),
        (1080, 900, 60),
    ],
)
def test_the_gpu_timeout_leaves_room_for_a_cpu_split(
    remaining_s: float | None, audio_s: float, expected_s: float
) -> None:
    assert remote.remote_timeout_s(remaining_s, audio_s) == expected_s


def test_the_wire_keeps_peaks_over_full_scale_and_silence() -> None:
    loud = np.array([[1.7, -0.5, 0.0], [0.2, -1.2, 0.9]], dtype=np.float32)
    decoded, rate = wire.decode(wire.encode(loud, MODEL_SAMPLE_RATE))
    assert rate == MODEL_SAMPLE_RATE
    np.testing.assert_allclose(decoded, loud, atol=2e-4)
    silence = np.zeros((2, 10), dtype=np.float32)
    np.testing.assert_array_equal(wire.decode(wire.encode(silence, MODEL_SAMPLE_RATE))[0], silence)


REMOTE = {
    "stems_remote_url": "https://me--barz-stems.modal.run",
    "stems_remote_token_id": TOKEN_ID,
    "stems_remote_token_secret": TOKEN_SECRET,
}


def test_empty_remote_settings_mean_no_gpu(settings: Settings) -> None:
    empty = Settings(**{**settings.model_dump(), **dict.fromkeys(REMOTE, "")})
    assert remote.make_remote_separator(empty) is None
    full = Settings(**{**settings.model_dump(), **REMOTE})
    assert remote.make_remote_separator(full) is not None


@pytest.mark.parametrize(
    "change",
    [
        {"stems_remote_token_secret": ""},
        {"stems_remote_url": ""},
        {"stems_remote_url": "http://me--barz-stems.modal.run"},
    ],
)
def test_incomplete_or_unencrypted_remote_settings_are_refused(
    settings: Settings, change: dict[str, str]
) -> None:
    with pytest.raises(ValidationError) as refused:
        Settings(**{**settings.model_dump(), **REMOTE, **change})
    assert TOKEN_SECRET not in str(refused.value)


@pytest.mark.models
def test_real_demucs_separates_the_same_over_the_wire(modal: FakeModal) -> None:
    import torch

    if not (Path(torch.hub.get_dir()) / "checkpoints" / HTDEMUCS_WEIGHTS).exists():
        pytest.skip("the htdemucs weights are not in the torch hub cache")
    demucs = DemucsSeparator()
    modal.gpu = demucs
    rng = np.random.default_rng(7)
    song = (0.3 * rng.standard_normal((2, 10 * MODEL_SAMPLE_RATE))).astype(np.float32)
    local = demucs.separate(song)
    over_the_wire = remote.RemoteSeparator(modal.url, TOKEN_ID, TOKEN_SECRET).separate(song, 120)
    assert set(over_the_wire) == set(STEM_GAIN)
    for name, stem in over_the_wire.items():
        assert stem.dtype == np.float32
        assert stem.shape == song.shape
        np.testing.assert_allclose(stem, local[name], atol=2e-3)
