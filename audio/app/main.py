import os
from typing import Annotated, Literal

from fastapi import APIRouter, Depends, FastAPI
from pydantic import BaseModel

from app.analysis.routes import router as analysis_router
from app.core.auth import get_settings, require_service_token
from app.core.errors import register_exception_handlers
from app.core.logging import AccessLogMiddleware, configure_logging
from app.core.request_id import RequestIdMiddleware
from app.core.settings import Settings
from app.dsp.routes import router as dsp_router


class HealthResponse(BaseModel):
    status: Literal["ok"]


class ServiceHealthResponse(HealthResponse):
    storage_writable: bool


def create_app(settings: Settings | None = None) -> FastAPI:
    resolved = settings if settings is not None else Settings()
    configure_logging(resolved.log_level)

    app = FastAPI(title="BARZ AI audio service", docs_url=None, redoc_url=None, openapi_url=None)
    app.state.settings = resolved
    app.add_middleware(AccessLogMiddleware)
    app.add_middleware(RequestIdMiddleware)
    register_exception_handlers(app)

    @app.get("/health")
    def health() -> HealthResponse:
        return HealthResponse(status="ok")

    v1 = APIRouter(prefix="/v1", dependencies=[Depends(require_service_token)])

    @v1.get("/health")
    def v1_health(
        current: Annotated[Settings, Depends(get_settings)],
    ) -> ServiceHealthResponse:
        storage = current.storage_dir
        writable = storage.is_dir() and os.access(storage, os.W_OK)
        return ServiceHealthResponse(status="ok", storage_writable=writable)

    v1.include_router(analysis_router)
    v1.include_router(dsp_router)
    app.include_router(v1)
    return app
