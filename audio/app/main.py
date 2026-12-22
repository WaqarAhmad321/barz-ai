import asyncio
from collections.abc import AsyncIterator, Callable
from contextlib import asynccontextmanager

from fastapi import APIRouter, FastAPI

from app.analysis.routes import router as analysis_router
from app.analysis.runtime import AnalysisModels, load_analysis_models
from app.analysis.version import ANALYZER_VERSION
from app.analysis.warm_up import warm_up_pipelines
from app.core.auth import PROTECTED
from app.core.errors import register_exception_handlers
from app.core.health import meta_router, public_router
from app.core.limiter import HeavyCallLimiter
from app.core.logging import configure_logging
from app.core.models import ModelProvider
from app.core.request_context import RequestContextMiddleware
from app.core.settings import Settings
from app.core.storage import Storage
from app.core.threads import pin_threads
from app.dsp.routes import router as dsp_router
from app.dsp.version import DSP_VERSION
from app.importer.routes import router as import_router
from app.stems.routes import router as stems_router

SERVICE_VERSIONS = {"analysis": ANALYZER_VERSION, "dsp": DSP_VERSION}

ModelLoader = Callable[[Settings], ModelProvider]


def load_and_warm_up(settings: Settings) -> AnalysisModels:
    models = load_analysis_models(settings)
    warm_up_pipelines(settings, models)
    return models


def create_app(settings: Settings | None = None, load_models: ModelLoader | None = None) -> FastAPI:
    resolved = settings if settings is not None else Settings()  # type: ignore[call-arg]
    loader = load_models if load_models is not None else load_and_warm_up
    configure_logging(resolved.log_level)

    @asynccontextmanager
    async def lifespan(app: FastAPI) -> AsyncIterator[None]:
        pin_threads(resolved.audio_threads_per_worker)
        # Off the event loop: with several workers, uvicorn's supervisor kills a worker that
        # doesn't answer its ping within seconds, and the warm-up takes about 30 s.
        app.state.models = await asyncio.to_thread(loader, resolved)
        yield

    app = FastAPI(
        title="BARZ AI audio service",
        docs_url=None,
        redoc_url=None,
        openapi_url=None,
        lifespan=lifespan,
    )
    app.state.settings = resolved
    app.state.storage = Storage(resolved.storage_dir)
    app.state.limiter = HeavyCallLimiter(render_slots=resolved.mix_render_concurrency)
    app.state.versions = dict(SERVICE_VERSIONS)
    app.add_middleware(RequestContextMiddleware)
    register_exception_handlers(app)

    v1_public = APIRouter(prefix="/v1")
    v1_public.include_router(public_router)
    v1 = APIRouter(prefix="/v1", dependencies=PROTECTED)
    v1.include_router(meta_router)
    v1.include_router(analysis_router)
    v1.include_router(dsp_router)
    v1.include_router(import_router)
    v1.include_router(stems_router)
    app.include_router(v1_public)
    app.include_router(v1)
    return app
