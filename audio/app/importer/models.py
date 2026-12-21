"""Request and response models for /v1/import/*, mirrored by the server's beats module."""

from typing import Annotated

from pydantic import BaseModel, ConfigDict, Field, StringConstraints

from app.dsp.models import STORAGE_KEY_MAX_LENGTH

MIN_DURATION_S = 1
MAX_DURATION_S = 600


class ImportModel(BaseModel):
    model_config = ConfigDict(extra="forbid", frozen=True, allow_inf_nan=False)


class YoutubeImportRequest(ImportModel):
    url: Annotated[str, StringConstraints(min_length=1, max_length=2048)]
    output_key: Annotated[str, StringConstraints(min_length=1, max_length=STORAGE_KEY_MAX_LENGTH)]
    max_duration_s: Annotated[int, Field(ge=MIN_DURATION_S, le=MAX_DURATION_S)]


class YoutubeImportResponse(ImportModel):
    duration_s: float
    title: str | None
