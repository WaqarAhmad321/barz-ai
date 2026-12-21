from fastapi import APIRouter

from app.core.context import Context
from app.stems.models import MixdownRequest, MixdownResponse, SplitRequest, SplitResponse
from app.stems.service import mixdown_stems, split_stems

router = APIRouter(prefix="/stems")


@router.post("/split", response_model=SplitResponse)
def split(body: SplitRequest, ctx: Context) -> SplitResponse:
    return split_stems(ctx, body)


@router.post("/mixdown", response_model=MixdownResponse)
def mixdown(body: MixdownRequest, ctx: Context) -> MixdownResponse:
    return mixdown_stems(ctx, body)
