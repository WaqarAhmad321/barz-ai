from collections.abc import Callable

from fastapi import APIRouter
from fastapi.responses import JSONResponse

from app.core.context import CallContext, Context
from app.core.errors import problem_response
from app.core.storage import require_distinct_keys
from app.dsp.errors import DspError
from app.dsp.models import (
    ChainRequest,
    ChainResponse,
    MasterRequest,
    MasterResponse,
    MixRequest,
    MixResponse,
    VersionResponse,
)
from app.dsp.service import run_chain, run_master, run_mix
from app.dsp.version import dsp_components, dsp_version

router = APIRouter(prefix="/dsp")


def _render[T](ctx: CallContext, work: Callable[[], T]) -> T | JSONResponse:
    try:
        with ctx.heavy("render"):
            return work()
    except DspError as error:
        ctx.log(error_code=error.code.value)
        return problem_response(error.status, error.code, error.detail)


@router.get("/version")
def version() -> VersionResponse:
    return VersionResponse(dsp_version=dsp_version(), components=dsp_components())


@router.post("/chain", response_model=ChainResponse)
def chain(body: ChainRequest, ctx: Context) -> ChainResponse | JSONResponse:
    outputs = [body.output.audio_key, body.output.peaks_key]
    require_distinct_keys([body.take_key], outputs)
    return _render(ctx, lambda: run_chain(ctx, body))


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
    require_distinct_keys(inputs, outputs)
    return _render(ctx, lambda: run_mix(ctx, body))


@router.post("/master", response_model=MasterResponse)
def master(body: MasterRequest, ctx: Context) -> MasterResponse | JSONResponse:
    output = body.output
    outputs = [output.wav_key, output.peaks_key, *([output.mp3_key] if output.mp3_key else [])]
    require_distinct_keys([body.mix_key], outputs)
    return _render(ctx, lambda: run_master(ctx, body))
