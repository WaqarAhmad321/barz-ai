from fastapi import APIRouter

from app.analysis.beat.pipeline import run_beat_analysis
from app.analysis.beat.schemas import BeatAnalysisRequest, BeatAnalysisResponse
from app.analysis.ingest.pipeline import run_ingest
from app.analysis.ingest.schemas import IngestRequest, IngestResponse
from app.core.context import Context

router = APIRouter()


@router.post("/ingest/audio")
def ingest_audio(body: IngestRequest, ctx: Context) -> IngestResponse:
    with ctx.heavy():
        return run_ingest(body, ctx)


@router.post("/analyze/beat")
def analyze_beat(body: BeatAnalysisRequest, ctx: Context) -> BeatAnalysisResponse:
    with ctx.heavy():
        return run_beat_analysis(body, ctx)
