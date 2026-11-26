from fastapi import APIRouter

from app.analysis.ingest.pipeline import run_ingest
from app.analysis.ingest.schemas import IngestRequest, IngestResponse
from app.core.context import Context

router = APIRouter()


@router.post("/ingest/audio")
def ingest_audio(body: IngestRequest, ctx: Context) -> IngestResponse:
    with ctx.heavy():
        return run_ingest(body, ctx)
