from enum import StrEnum
from http import HTTPStatus

from fastapi import FastAPI, Request
from fastapi.exceptions import RequestValidationError
from fastapi.responses import JSONResponse
from starlette.exceptions import HTTPException as StarletteHTTPException

PROBLEM_JSON = "application/problem+json"
BUSY_RETRY_AFTER_SECONDS = 5
MEMORY_BUSY_RETRY_AFTER_SECONDS = 15


class ErrorCode(StrEnum):
    INVALID_REQUEST = "invalid_request"
    INVALID_STORAGE_KEY = "invalid_storage_key"
    UNAUTHORIZED = "unauthorized"
    NOT_FOUND = "not_found"
    METHOD_NOT_ALLOWED = "method_not_allowed"
    INPUT_NOT_FOUND = "input_not_found"
    UNSUPPORTED_AUDIO_FORMAT = "unsupported_audio_format"
    AUDIO_UNREADABLE = "audio_unreadable"
    NO_AUDIO_STREAM = "no_audio_stream"
    DURATION_OUT_OF_RANGE = "duration_out_of_range"
    INVALID_RANGE = "invalid_range"
    MIX_TOO_LONG = "mix_too_long"
    SILENT_INPUT = "silent_input"
    YOUTUBE_UNAVAILABLE = "youtube_unavailable"
    TOO_LONG = "too_long"
    NOT_AUDIO = "not_audio"
    BUSY = "busy"
    NOT_READY = "not_ready"
    DEADLINE_EXCEEDED = "deadline_exceeded"
    INTERNAL_ERROR = "internal_error"


STATUS_BY_CODE: dict[ErrorCode, int] = {
    ErrorCode.INVALID_REQUEST: 400,
    ErrorCode.INVALID_STORAGE_KEY: 400,
    ErrorCode.UNAUTHORIZED: 401,
    ErrorCode.NOT_FOUND: 404,
    ErrorCode.METHOD_NOT_ALLOWED: 405,
    ErrorCode.INPUT_NOT_FOUND: 404,
    ErrorCode.UNSUPPORTED_AUDIO_FORMAT: 415,
    ErrorCode.AUDIO_UNREADABLE: 422,
    ErrorCode.NO_AUDIO_STREAM: 422,
    ErrorCode.DURATION_OUT_OF_RANGE: 422,
    ErrorCode.INVALID_RANGE: 422,
    ErrorCode.MIX_TOO_LONG: 422,
    ErrorCode.SILENT_INPUT: 422,
    ErrorCode.YOUTUBE_UNAVAILABLE: 502,
    ErrorCode.TOO_LONG: 422,
    ErrorCode.NOT_AUDIO: 422,
    ErrorCode.BUSY: 503,
    ErrorCode.NOT_READY: 503,
    ErrorCode.DEADLINE_EXCEEDED: 504,
    ErrorCode.INTERNAL_ERROR: 500,
}


class ServiceError(Exception):
    def __init__(
        self,
        code: ErrorCode,
        detail: str,
        *,
        errors: dict[str, list[str]] | None = None,
        headers: dict[str, str] | None = None,
    ) -> None:
        super().__init__(detail)
        self.code = code
        self.status = STATUS_BY_CODE[code]
        self.detail = detail
        self.errors = errors
        self.headers = headers


def busy_error() -> ServiceError:
    return ServiceError(
        ErrorCode.BUSY,
        "This worker is already running a heavy call. Retry after the Retry-After delay.",
        headers={"Retry-After": str(BUSY_RETRY_AFTER_SECONDS)},
    )


def memory_busy_error() -> ServiceError:
    return ServiceError(
        ErrorCode.BUSY,
        "Another large analysis is using this host's memory. Retry after the Retry-After delay.",
        headers={"Retry-After": str(MEMORY_BUSY_RETRY_AFTER_SECONDS)},
    )


def problem_response(
    status: int,
    code: ErrorCode,
    detail: str,
    errors: dict[str, list[str]] | None = None,
    headers: dict[str, str] | None = None,
) -> JSONResponse:
    body: dict[str, object] = {
        "type": "about:blank",
        "title": HTTPStatus(status).phrase,
        "status": status,
        "code": code.value,
        "detail": detail,
    }
    if errors is not None:
        body["errors"] = errors
    return JSONResponse(body, status_code=status, media_type=PROBLEM_JSON, headers=headers)


def _service_error_handler(_: Request, exc: Exception) -> JSONResponse:
    assert isinstance(exc, ServiceError)  # noqa: S101
    return problem_response(exc.status, exc.code, exc.detail, exc.errors, exc.headers)


def _http_exception_handler(_: Request, exc: Exception) -> JSONResponse:
    assert isinstance(exc, StarletteHTTPException)  # noqa: S101
    code_by_status = {404: ErrorCode.NOT_FOUND, 405: ErrorCode.METHOD_NOT_ALLOWED}
    code = code_by_status.get(exc.status_code, ErrorCode.INVALID_REQUEST)
    detail = exc.detail if isinstance(exc.detail, str) else HTTPStatus(exc.status_code).phrase
    return problem_response(exc.status_code, code, detail, headers=dict(exc.headers or {}))


def _validation_exception_handler(_: Request, exc: Exception) -> JSONResponse:
    assert isinstance(exc, RequestValidationError)  # noqa: S101
    errors: dict[str, list[str]] = {}
    for error in exc.errors():
        location = [str(part) for part in error["loc"]]
        field = ".".join(location[1:] if len(location) > 1 else location)
        errors.setdefault(field, []).append(error["msg"])
    return problem_response(
        400, ErrorCode.INVALID_REQUEST, "Request validation failed.", errors=errors
    )


def internal_error_response() -> JSONResponse:
    return problem_response(
        500, ErrorCode.INTERNAL_ERROR, "Internal error in the audio service; see its log."
    )


def register_exception_handlers(app: FastAPI) -> None:
    app.add_exception_handler(ServiceError, _service_error_handler)
    app.add_exception_handler(StarletteHTTPException, _http_exception_handler)
    app.add_exception_handler(RequestValidationError, _validation_exception_handler)
