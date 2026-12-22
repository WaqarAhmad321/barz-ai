"""Client for the GPU splitter on Modal (ADR 0016). Any failure is a `RemoteSeparationError`, and
the caller then splits on this machine's CPU instead."""

import asyncio
import math
from http import HTTPStatus
from typing import Literal

import httpx
import numpy as np
import soundfile as sf

from app.core.settings import Settings
from app.stems import wire
from app.stems.models import STEM_NAMES
from app.stems.separator import MODEL_CHANNELS, MODEL_SAMPLE_RATE

REMOTE_TIMEOUT_S = 240.0
# A song too long for the CPU to finish in time still gets a try on the GPU.
MIN_REMOTE_TIMEOUT_S = 60.0
# The CPU takes about 1.35 s per second of audio on the 2-vCPU server, plus the memory-lock wait,
# loading the model and writing the stems.
LOCAL_SECONDS_PER_AUDIO_SECOND = 1.5
LOCAL_OVERHEAD_S = 60.0
# Modal answers 303 to a result URL each time a request passes 150 s.
MAX_RESULT_REDIRECTS = 5
ERROR_BODY_CHARS = 200

FailureReason = Literal["timeout", "unreachable", "unauthorized", "http_error", "invalid_response"]


class RemoteSeparationError(Exception):
    def __init__(self, reason: FailureReason, detail: str, status: int | None = None) -> None:
        super().__init__(detail)
        self.reason = reason
        self.detail = detail
        self.status = status


def remote_timeout_s(remaining_s: float | None, audio_s: float) -> float:
    """How long the GPU may take while the caller's deadline still leaves room for a CPU split."""
    if remaining_s is None:
        return REMOTE_TIMEOUT_S
    spare = remaining_s - LOCAL_OVERHEAD_S - audio_s * LOCAL_SECONDS_PER_AUDIO_SECOND
    return min(REMOTE_TIMEOUT_S, max(spare, MIN_REMOTE_TIMEOUT_S))


class RemoteSeparator:
    def __init__(self, url: str, token_id: str, token_secret: str) -> None:
        self._url = url.rstrip("/") + wire.SEPARATE_PATH
        self._auth = {"Modal-Key": token_id, "Modal-Secret": token_secret}

    def separate(self, stereo: np.ndarray, timeout_s: float) -> dict[str, np.ndarray]:
        upload = wire.encode(stereo, MODEL_SAMPLE_RATE)
        try:
            response = asyncio.run(self._request(upload, timeout_s))
        except (TimeoutError, httpx.TimeoutException) as error:
            raise RemoteSeparationError("timeout", f"No answer in {timeout_s:.0f} s.") from error
        except (httpx.HTTPError, httpx.InvalidURL) as error:
            raise RemoteSeparationError("unreachable", repr(error)) from error
        self._require_ok(response)
        return self._stems_of(response, frames=stereo.shape[1])

    async def _request(self, upload: wire.ScaledFlac, timeout_s: float) -> httpx.Response:
        # httpx times each read on its own; only the outer timeout caps the whole call.
        async with asyncio.timeout(timeout_s), httpx.AsyncClient(timeout=timeout_s) as client:
            response = await client.post(
                self._url,
                content=upload.data,
                headers={
                    **self._auth,
                    "Content-Type": wire.FLAC_MEDIA_TYPE,
                    wire.SCALE_HEADER: repr(upload.scale),
                },
            )
            for _ in range(MAX_RESULT_REDIRECTS):
                if response.status_code != HTTPStatus.SEE_OTHER:
                    break
                response = await client.get(self._result_url(response), headers=self._auth)
            return response

    def _result_url(self, response: httpx.Response) -> httpx.URL:
        target = response.url.join(response.headers.get("Location", ""))
        same_origin = (target.scheme, target.host, target.port) == (
            response.url.scheme,
            response.url.host,
            response.url.port,
        )
        if not same_origin:
            raise RemoteSeparationError(
                "invalid_response", "Redirected to another host; the token stays here."
            )
        return target

    def _require_ok(self, response: httpx.Response) -> None:
        status = response.status_code
        if status == HTTPStatus.OK:
            return
        refused = status in (HTTPStatus.UNAUTHORIZED, HTTPStatus.FORBIDDEN)
        raise RemoteSeparationError(
            "unauthorized" if refused else "http_error",
            response.text[:ERROR_BODY_CHARS],
            status,
        )

    def _stems_of(self, response: httpx.Response, frames: int) -> dict[str, np.ndarray]:
        try:
            scale = float(response.headers[wire.SCALE_HEADER])
            names = response.headers[wire.STEMS_HEADER].split(",")
            stacked, sample_rate = wire.decode(wire.ScaledFlac(response.content, scale))
        except (KeyError, ValueError, sf.SoundFileError) as error:
            raise RemoteSeparationError("invalid_response", repr(error)) from error
        expected_shape = (len(STEM_NAMES) * MODEL_CHANNELS, frames)
        if (
            not math.isfinite(scale)
            or sorted(names) != sorted(STEM_NAMES)
            or stacked.shape != expected_shape
            or sample_rate != MODEL_SAMPLE_RATE
        ):
            raise RemoteSeparationError(
                "invalid_response",
                f"Got {names} with shape {stacked.shape} at {sample_rate} Hz.",
            )
        return wire.unstack_stems(stacked, names)


def make_remote_separator(settings: Settings) -> RemoteSeparator | None:
    """None when no GPU splitter is configured."""
    url = settings.stems_remote_url
    token_id = settings.stems_remote_token_id
    token_secret = settings.stems_remote_token_secret
    if url is None or token_id is None or token_secret is None:
        return None
    return RemoteSeparator(str(url), token_id.get_secret_value(), token_secret.get_secret_value())
