from collections.abc import Callable
from typing import Annotated

from fastapi import APIRouter, Body
from fastapi.responses import JSONResponse

from app.core.context import CallContext, Context
from app.core.errors import ErrorCode, ServiceError, problem_response
from app.core.storage import require_distinct_keys, validate_key
from app.dsp.errors import DspError
from app.dsp.models import (
    ChainRequest,
    ChainResponse,
    DspModel,
    MasterRequest,
    MasterResponse,
    MixRequest,
    MixResponse,
    VersionResponse,
)
from app.dsp.plan import (
    PlanRequest,
    PlanResponse,
    PresetCatalogue,
    preset_catalogue,
    require_plan_hash,
    resolve_plan,
)
from app.dsp.service import run_chain, run_master, run_mix
from app.dsp.version import dsp_components, dsp_version

router = APIRouter(prefix="/dsp")

RENDER_KIND = "render"


def require_render_outputs(inputs: list[str], outputs: list[str]) -> None:
    """Renders write only to well-formed `render` keys, checked before any work, so a bad key
    can never overwrite a take or beat or leave half the outputs written."""
    for key in outputs:
        validate_key(key)
        if key.split("/", 1)[0] != RENDER_KIND:
            raise ServiceError(
                ErrorCode.INVALID_STORAGE_KEY,
                f"Output key '{key[:80]}' is not a render key. Allocate every output with "
                f"storage.new_key('{RENDER_KIND}', ext).",
            )
    require_distinct_keys(inputs, outputs)


def _render[T](
    ctx: CallContext, plan: DspModel, plan_hash: str, work: Callable[[], T]
) -> T | JSONResponse:
    """The plan hash is checked before taking a render slot, so a bad hash is 422, never 503."""
    try:
        require_plan_hash(plan, plan_hash)
        with ctx.heavy("render"):
            return work()
    except DspError as error:
        ctx.log(error_code=error.code.value)
        return problem_response(error.status, error.code, error.detail)


@router.get("/version")
def version() -> VersionResponse:
    return VersionResponse(dsp_version=dsp_version(), components=dsp_components())


@router.get("/presets")
def presets() -> PresetCatalogue:
    return preset_catalogue()


@router.post("/plan", response_model=PlanResponse)
def plan(body: Annotated[PlanRequest, Body()]) -> PlanResponse:
    return resolve_plan(body)


@router.post("/chain", response_model=ChainResponse)
def chain(body: ChainRequest, ctx: Context) -> ChainResponse | JSONResponse:
    outputs = [body.output.audio_key, body.output.peaks_key]
    require_render_outputs([body.take_key], outputs)
    return _render(ctx, body.plan, body.plan_hash, lambda: run_chain(ctx, body))


@router.post("/mix", response_model=MixResponse)
def mix(body: MixRequest, ctx: Context) -> MixResponse | JSONResponse:
    inputs = [t.stem_key for t in body.plan.tracks] + (
        [body.plan.beat.key] if body.plan.beat.key else []
    )
    output = body.output
    outputs = [
        output.audio_key,
        output.peaks_key,
        *([output.listen_key] if output.listen_key else []),
    ]
    require_render_outputs(inputs, outputs)
    return _render(ctx, body.plan, body.plan_hash, lambda: run_mix(ctx, body))


@router.post("/master", response_model=MasterResponse)
def master(body: MasterRequest, ctx: Context) -> MasterResponse | JSONResponse:
    output = body.output
    outputs = [output.wav_key, output.peaks_key, *([output.mp3_key] if output.mp3_key else [])]
    require_render_outputs([body.mix_key], outputs)
    return _render(ctx, body.plan, body.plan_hash, lambda: run_master(ctx, body))
