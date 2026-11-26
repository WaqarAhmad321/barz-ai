import re
import uuid
from contextvars import ContextVar
from dataclasses import dataclass, field

from starlette.middleware.base import BaseHTTPMiddleware, RequestResponseEndpoint
from starlette.requests import Request
from starlette.responses import Response

REQUEST_ID_HEADER = "X-Request-Id"
JOB_ID_HEADER = "X-Job-Id"
VALID_ID = re.compile(r"^[A-Za-z0-9._-]{1,128}$")


@dataclass
class RequestContext:
    request_id: str
    request_id_supplied: bool
    job_id: str | None
    log_fields: dict[str, object] = field(default_factory=dict)
    step_timings_ms: dict[str, float] = field(default_factory=dict)


request_context_var: ContextVar[RequestContext | None] = ContextVar("request_context", default=None)


def current_context() -> RequestContext | None:
    return request_context_var.get()


def _valid_header(request: Request, name: str) -> str | None:
    value = request.headers.get(name)
    return value if value is not None and VALID_ID.fullmatch(value) else None


class RequestContextMiddleware(BaseHTTPMiddleware):
    async def dispatch(self, request: Request, call_next: RequestResponseEndpoint) -> Response:
        supplied = _valid_header(request, REQUEST_ID_HEADER)
        context = RequestContext(
            request_id=supplied or uuid.uuid4().hex,
            request_id_supplied=supplied is not None,
            job_id=_valid_header(request, JOB_ID_HEADER),
        )
        request.state.context = context
        token = request_context_var.set(context)
        try:
            response = await call_next(request)
        finally:
            request_context_var.reset(token)
        response.headers[REQUEST_ID_HEADER] = context.request_id
        return response
