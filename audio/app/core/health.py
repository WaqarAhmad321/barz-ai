from typing import Literal

from fastapi import APIRouter, Request
from fastapi.responses import JSONResponse

from app.core.ffmpeg import ffmpeg_available, ffmpeg_version
from app.core.models import ModelInfo, ModelProvider
from app.core.schemas import StrictModel
from app.core.settings import Settings
from app.core.storage import Storage

MAX_INPUT_DURATION_MS = 600_000

CheckResult = Literal["ok", "fail"]


class HealthResponse(StrictModel):
    status: Literal["ok"]


class ReadyChecks(StrictModel):
    ffmpeg: CheckResult
    storage: CheckResult
    models: CheckResult


class ReadyResponse(StrictModel):
    status: Literal["ready", "not_ready"]
    checks: ReadyChecks


class Limits(StrictModel):
    max_input_duration_ms: int
    workers: int
    threads_per_worker: int
    analysis_calls_per_worker: int
    render_calls_per_worker: int


class MetaResponse(StrictModel):
    service: Literal["barz-audio"]
    versions: dict[str, str]
    models: list[ModelInfo]
    ffmpeg_version: str | None
    limits: Limits


public_router = APIRouter()
meta_router = APIRouter()


def _result(passed: bool) -> CheckResult:
    return "ok" if passed else "fail"


@public_router.get("/health")
def health() -> HealthResponse:
    return HealthResponse(status="ok")


@public_router.get("/health/ready", response_model=ReadyResponse)
def ready(request: Request) -> JSONResponse:
    storage: Storage = request.app.state.storage
    models: ModelProvider = request.app.state.models
    checks = ReadyChecks(
        ffmpeg=_result(ffmpeg_available()),
        storage=_result(storage.writable()),
        models=_result(models.ready),
    )
    all_ok = all(value == "ok" for value in checks.model_dump().values())
    body = ReadyResponse(status="ready" if all_ok else "not_ready", checks=checks)
    return JSONResponse(body.model_dump(), status_code=200 if all_ok else 503)


@meta_router.get("/meta")
def meta(request: Request) -> MetaResponse:
    settings: Settings = request.app.state.settings
    models: ModelProvider = request.app.state.models
    return MetaResponse(
        service="barz-audio",
        versions=request.app.state.versions,
        models=models.describe(),
        ffmpeg_version=ffmpeg_version(),
        limits=Limits(
            max_input_duration_ms=MAX_INPUT_DURATION_MS,
            workers=settings.audio_workers,
            threads_per_worker=settings.audio_threads_per_worker,
            analysis_calls_per_worker=request.app.state.limiter.capacity["analysis"],
            render_calls_per_worker=request.app.state.limiter.capacity["render"],
        ),
    )
