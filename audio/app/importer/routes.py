from fastapi import APIRouter

from app.core.context import Context
from app.importer.models import YoutubeImportRequest, YoutubeImportResponse
from app.importer.youtube import import_youtube

router = APIRouter(prefix="/import")


@router.post("/youtube", response_model=YoutubeImportResponse)
def youtube(body: YoutubeImportRequest, ctx: Context) -> YoutubeImportResponse:
    return import_youtube(ctx, body)
