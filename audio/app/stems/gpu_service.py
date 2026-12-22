"""The HTTP side of the GPU splitter, deployed by `modal_app/stems.py`. It has no auth of its own:
Modal checks the proxy token before a request reaches the container."""

from collections.abc import Callable
from typing import Annotated

import numpy as np
from fastapi import Body, FastAPI, Header, Response

from app.stems import wire
from app.stems.separator import MODEL_NAME

Separate = Callable[[np.ndarray], dict[str, np.ndarray]]


def create_gpu_service(separate: Separate, device: str) -> FastAPI:
    api = FastAPI(
        title="BARZ AI GPU stem splitter", docs_url=None, redoc_url=None, openapi_url=None
    )

    @api.get(wire.HEALTH_PATH)
    def health() -> dict[str, str]:
        return {"model": MODEL_NAME, "device": device}

    @api.post(wire.SEPARATE_PATH)
    def separate_song(
        flac: Annotated[bytes, Body(media_type=wire.FLAC_MEDIA_TYPE)],
        scale: Annotated[float, Header(alias=wire.SCALE_HEADER, gt=0)],
    ) -> Response:
        stereo, sample_rate = wire.decode(wire.ScaledFlac(flac, scale))
        stems, names = wire.encode_stems(separate(stereo), sample_rate)
        return Response(
            stems.data,
            media_type=wire.FLAC_MEDIA_TYPE,
            headers={wire.SCALE_HEADER: repr(stems.scale), wire.STEMS_HEADER: names},
        )

    return api
