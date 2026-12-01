import io
import json
import logging
import os
import time
from collections.abc import Iterator
from pathlib import Path

import pytest
from fastapi import APIRouter, FastAPI
from fastapi.routing import APIRoute, BaseRoute
from fastapi.testclient import TestClient
from pydantic import ValidationError

from app.core.auth import PROTECTED
from app.core.context import Context
from app.core.errors import ErrorCode, ServiceError
from app.core.logging import JsonFormatter
from app.core.models import ModelInfo
from app.core.request_context import ACCESS_LOGGER_NAME
from app.core.settings import Settings
from app.core.storage import Storage
from app.main import create_app
from tests.conftest import REQUEST_ID, TEST_TOKEN

KEY = "take/3f/3fa9c2d1e0b4a5968778695a4b3c2d1e.flac"
PUBLIC_PATHS = {"/v1/health", "/v1/health/ready"}


class ReadyModels:
    ready = True

    @property
    def problems(self) -> list[str]:
        return []

    def describe(self) -> list[ModelInfo]:
        return [
            ModelInfo(
                name="aligner",
                source="facebook/wav2vec2-xlsr-53-espeak-cv-ft",
                revision="2c733782da5604684829819a5eb744c193fe9398",
                licence="Apache-2.0",
                variant="int8",
                loaded=True,
            )
        ]


def _with_heavy_route(app: FastAPI) -> FastAPI:
    router = APIRouter(prefix="/v1/test", dependencies=PROTECTED)

    @router.post("/heavy")
    def heavy(ctx: Context) -> dict[str, str]:
        with ctx.heavy(), ctx.step("work"):
            return {"status": "done"}

    @router.post("/render")
    def render(ctx: Context) -> dict[str, str]:
        with ctx.heavy("render"):
            return {"status": "rendered"}

    @router.post("/crash")
    def crash() -> dict[str, str]:
        raise RuntimeError("boom at /srv/secret/path")

    app.include_router(router)
    return app


@pytest.fixture
def heavy_client(settings: Settings) -> Iterator[TestClient]:
    app = _with_heavy_route(create_app(settings, load_models=lambda _: ReadyModels()))
    with TestClient(app) as test_client:
        yield test_client


def test_health_is_public_and_gets_a_request_id(client: TestClient) -> None:
    response = client.get("/v1/health")
    assert response.status_code == 200
    assert response.json() == {"status": "ok"}
    assert len(response.headers["x-request-id"]) == 32


def test_ready_is_503_until_models_load(client: TestClient) -> None:
    response = client.get("/v1/health/ready")
    assert response.status_code == 503
    assert response.json() == {
        "status": "not_ready",
        "checks": {"ffmpeg": "ok", "storage": "ok", "models": "fail"},
    }


def test_ready_when_models_loaded(heavy_client: TestClient) -> None:
    response = heavy_client.get("/v1/health/ready")
    assert response.status_code == 200
    assert response.json()["status"] == "ready"


def test_ready_fails_when_storage_is_missing(tmp_path: Path) -> None:
    settings = Settings(
        audio_service_token=TEST_TOKEN,
        storage_dir=tmp_path / "absent",
        model_dir=tmp_path / "models",
    )
    with TestClient(create_app(settings, load_models=lambda _: ReadyModels())) as client:
        response = client.get("/v1/health/ready")
    assert response.status_code == 503
    assert response.json()["checks"]["storage"] == "fail"


def test_meta_reports_versions_models_and_limits(
    heavy_client: TestClient, headers: dict[str, str]
) -> None:
    response = heavy_client.get("/v1/meta", headers=headers)
    assert response.status_code == 200
    body = response.json()
    assert body["versions"]["analysis"].count(".") == 2
    assert body["models"][0]["licence"] == "Apache-2.0"
    assert body["limits"] == {
        "max_input_duration_ms": 600000,
        "workers": 2,
        "threads_per_worker": 2,
        "analysis_calls_per_worker": 1,
        "render_calls_per_worker": 2,
    }
    assert body["ffmpeg_version"]


def _all_routes(routes: list[BaseRoute], prefix: str = "") -> list[tuple[str, str]]:
    found: list[tuple[str, str]] = []
    for route in routes:
        if isinstance(route, APIRoute):
            found.extend((method, prefix + route.path) for method in route.methods)
        elif hasattr(route, "original_router"):
            nested_prefix = prefix + route.include_context.prefix  # type: ignore[attr-defined]
            found.extend(_all_routes(route.original_router.routes, nested_prefix))  # type: ignore[attr-defined]
    return found


def _protected_routes(app: FastAPI) -> list[tuple[str, str]]:
    return [(m, path) for m, path in _all_routes(app.routes) if path not in PUBLIC_PATHS]


@pytest.mark.parametrize("token_header", [None, "x" * 40, TEST_TOKEN[:-1]])
def test_every_non_health_route_needs_the_token(
    heavy_client: TestClient, token_header: str | None
) -> None:
    headers = {"X-Request-Id": REQUEST_ID}
    if token_header is not None:
        headers["X-Audio-Token"] = token_header
    routes = _protected_routes(heavy_client.app)  # type: ignore[arg-type]
    assert ("GET", "/v1/meta") in routes
    assert ("POST", "/v1/test/heavy") in routes
    for method, path in routes:
        response = heavy_client.request(method, path, headers=headers, json={})
        assert response.status_code == 401, (method, path)
        assert response.headers["content-type"].startswith("application/problem+json")
        assert response.json()["code"] == "unauthorized"


def test_missing_request_id_is_400(heavy_client: TestClient) -> None:
    response = heavy_client.get("/v1/meta", headers={"X-Audio-Token": TEST_TOKEN})
    assert response.status_code == 400
    assert response.json()["code"] == "invalid_request"


@pytest.mark.parametrize("bad", ["has space", "a" * 129, "semi;colon"])
def test_malformed_request_id_is_400(heavy_client: TestClient, bad: str) -> None:
    response = heavy_client.get(
        "/v1/meta", headers={"X-Audio-Token": TEST_TOKEN, "X-Request-Id": bad}
    )
    assert response.status_code == 400


def test_request_id_is_echoed_and_logged(heavy_client: TestClient, headers: dict[str, str]) -> None:
    stream = io.StringIO()
    handler = logging.StreamHandler(stream)
    handler.setFormatter(JsonFormatter())
    access = logging.getLogger(ACCESS_LOGGER_NAME)
    access.addHandler(handler)
    try:
        response = heavy_client.post("/v1/test/heavy", headers={**headers, "X-Job-Id": "job-42"})
    finally:
        access.removeHandler(handler)
    assert response.headers["x-request-id"] == REQUEST_ID
    line = json.loads(stream.getvalue().strip().splitlines()[-1])
    assert line["request_id"] == REQUEST_ID
    assert line["job_id"] == "job-42"
    assert line["route"] == "/v1/test/heavy"
    assert line["status"] == 200
    assert "work" in line["steps_ms"]
    assert TEST_TOKEN not in stream.getvalue()


def test_crash_is_500_problem_with_request_id_logged(
    heavy_client: TestClient, headers: dict[str, str]
) -> None:
    stream = io.StringIO()
    handler = logging.StreamHandler(stream)
    handler.setFormatter(JsonFormatter())
    root = logging.getLogger()
    root.addHandler(handler)
    try:
        response = heavy_client.post("/v1/test/crash", headers=headers)
    finally:
        root.removeHandler(handler)
    assert response.status_code == 500
    assert response.headers["x-request-id"] == REQUEST_ID
    assert response.json()["code"] == "internal_error"
    assert "/srv/secret" not in response.text
    lines = [json.loads(line) for line in stream.getvalue().strip().splitlines()]
    crash_line = next(line for line in lines if line["event"] == "unhandled exception")
    access_line = next(line for line in lines if line["event"] == "request")
    assert crash_line["request_id"] == REQUEST_ID
    assert "RuntimeError" in crash_line["exception"]
    assert access_line["request_id"] == REQUEST_ID
    assert access_line["status"] == 500


def test_second_heavy_call_on_a_busy_worker_is_503(
    heavy_client: TestClient, headers: dict[str, str]
) -> None:
    limiter = heavy_client.app.state.limiter  # type: ignore[attr-defined]
    with limiter.slot():
        response = heavy_client.post("/v1/test/heavy", headers=headers)
        meta = heavy_client.get("/v1/meta", headers=headers)
    assert response.status_code == 503
    assert response.headers["retry-after"] == "5"
    assert response.json()["code"] == "busy"
    assert meta.status_code == 200
    assert heavy_client.post("/v1/test/heavy", headers=headers).status_code == 200


def test_renders_have_their_own_slots(heavy_client: TestClient, headers: dict[str, str]) -> None:
    limiter = heavy_client.app.state.limiter  # type: ignore[attr-defined]
    with limiter.slot("analysis"):
        assert heavy_client.post("/v1/test/render", headers=headers).status_code == 200
    with limiter.slot("render"), limiter.slot("render"):
        busy = heavy_client.post("/v1/test/render", headers=headers)
        assert heavy_client.post("/v1/test/heavy", headers=headers).status_code == 200
    assert busy.status_code == 503
    assert busy.json()["code"] == "busy"


def test_past_deadline_is_504(heavy_client: TestClient, headers: dict[str, str]) -> None:
    past = str(int(time.time() * 1000) - 1)
    response = heavy_client.post("/v1/test/heavy", headers={**headers, "X-Deadline-Ms": past})
    assert response.status_code == 504
    assert response.json()["code"] == "deadline_exceeded"


def test_future_deadline_runs(heavy_client: TestClient, headers: dict[str, str]) -> None:
    future = str(int(time.time() * 1000) + 60_000)
    response = heavy_client.post("/v1/test/heavy", headers={**headers, "X-Deadline-Ms": future})
    assert response.status_code == 200


def test_malformed_deadline_is_400(heavy_client: TestClient, headers: dict[str, str]) -> None:
    response = heavy_client.post("/v1/test/heavy", headers={**headers, "X-Deadline-Ms": "soon"})
    assert response.status_code == 400


def test_unknown_path_is_404_problem(client: TestClient) -> None:
    response = client.get("/nope")
    assert response.status_code == 404
    assert response.json()["code"] == "not_found"


@pytest.mark.parametrize(
    "key",
    [
        "../etc/passwd",
        "/etc/passwd",
        "take/3f/../../../etc/passwd.flac",
        "take/3F/3FA9C2D1E0B4A5968778695A4B3C2D1E.flac",
        "take/aa/3fa9c2d1e0b4a5968778695a4b3c2d1e.flac",
        "take/3f/3fa9c2d1e0b4a5968778695a4b3c2d1e",
        "Take/3f/3fa9c2d1e0b4a5968778695a4b3c2d1e.flac",
        "",
    ],
)
def test_off_pattern_keys_are_refused(storage_dir: Path, key: str) -> None:
    storage = Storage(storage_dir)
    for resolve in (storage.input_path, storage.output_path):
        with pytest.raises(ServiceError) as error:
            resolve(key)
        assert error.value.code == "invalid_storage_key"


def test_symlink_escaping_the_root_is_refused(storage_dir: Path, tmp_path: Path) -> None:
    outside = tmp_path / "outside"
    (outside / "3f").mkdir(parents=True)
    (outside / "3f" / KEY.split("/")[-1]).write_bytes(b"secret")
    (storage_dir / "take").symlink_to(outside, target_is_directory=True)
    storage = Storage(storage_dir)
    for resolve in (storage.input_path, storage.output_path):
        with pytest.raises(ServiceError) as error:
            resolve(KEY)
        assert error.value.code == "invalid_storage_key"
    assert not (outside / "3f" / "tmp").exists()


def test_symlinked_file_escaping_the_root_is_refused(storage_dir: Path, tmp_path: Path) -> None:
    secret = tmp_path / "secret.flac"
    secret.write_bytes(b"secret")
    (storage_dir / "take" / "3f").mkdir(parents=True)
    (storage_dir / KEY).symlink_to(secret)
    storage = Storage(storage_dir)
    with pytest.raises(ServiceError) as error:
        storage.input_path(KEY)
    assert error.value.code == "invalid_storage_key"
    with pytest.raises(ServiceError):
        storage.output_path(KEY)


def test_missing_input_is_input_not_found(storage_dir: Path) -> None:
    with pytest.raises(ServiceError) as error:
        Storage(storage_dir).input_path(KEY)
    assert error.value.code == "input_not_found"
    assert error.value.status == 404


def test_atomic_output_renames_into_place(storage_dir: Path) -> None:
    storage = Storage(storage_dir)
    with storage.atomic_output(KEY) as temp:
        assert temp.parent == (storage_dir / KEY).parent
        temp.write_bytes(b"data")
        assert not (storage_dir / KEY).exists()
    assert (storage_dir / KEY).read_bytes() == b"data"
    assert os.listdir((storage_dir / KEY).parent) == [KEY.split("/")[-1]]


def test_failed_atomic_output_leaves_nothing(storage_dir: Path) -> None:
    storage = Storage(storage_dir)
    message = "encoder crashed"

    def write_then_crash() -> None:
        with storage.atomic_output(KEY) as temp:
            temp.write_bytes(b"partial")
            raise RuntimeError(message)

    with pytest.raises(RuntimeError, match=message):
        write_then_crash()
    assert os.listdir((storage_dir / KEY).parent) == []


@pytest.mark.parametrize(
    "code", [ErrorCode.INVALID_RANGE, ErrorCode.MIX_TOO_LONG, ErrorCode.SILENT_INPUT]
)
def test_dsp_input_codes_are_422(code: ErrorCode) -> None:
    assert ServiceError(code, "detail").status == 422


def test_short_token_is_rejected(tmp_path: Path) -> None:
    with pytest.raises(ValidationError):
        Settings(audio_service_token="short", storage_dir=tmp_path, model_dir=tmp_path)


def test_a_rejected_token_never_appears_in_the_error(tmp_path: Path) -> None:
    rejected = "not-long-enough-but-secret"
    with pytest.raises(ValidationError) as caught:
        Settings(audio_service_token=rejected, storage_dir=tmp_path, model_dir=tmp_path)
    assert rejected not in str(caught.value)


def test_relative_paths_are_rejected(tmp_path: Path) -> None:
    with pytest.raises(ValidationError):
        Settings(audio_service_token=TEST_TOKEN, storage_dir=Path("data"), model_dir=tmp_path)
