import hmac
from typing import Annotated

from fastapi import Depends, Header, Request

from app.core.errors import ErrorCode, ServiceError
from app.core.request_context import REQUEST_ID_HEADER, RequestContext
from app.core.settings import Settings

TOKEN_HEADER = "X-Audio-Token"  # noqa: S105


def get_settings(request: Request) -> Settings:
    settings: Settings = request.app.state.settings
    return settings


def require_service_token(
    settings: Annotated[Settings, Depends(get_settings)],
    x_audio_token: Annotated[str | None, Header()] = None,
) -> None:
    expected = settings.audio_service_token.get_secret_value().encode()
    provided = (x_audio_token or "").encode()
    if not hmac.compare_digest(provided, expected):
        raise ServiceError(ErrorCode.UNAUTHORIZED, f"Missing or invalid {TOKEN_HEADER}.")


def require_request_id(request: Request) -> None:
    context: RequestContext = request.state.context
    if not context.request_id_supplied:
        raise ServiceError(
            ErrorCode.INVALID_REQUEST,
            f"{REQUEST_ID_HEADER} is required: 1 to 128 letters, digits, '.', '_' or '-'.",
        )


PROTECTED = [Depends(require_service_token), Depends(require_request_id)]
