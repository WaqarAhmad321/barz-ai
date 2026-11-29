import logging
import re
import time
import uuid
from contextvars import ContextVar
from dataclasses import dataclass, field

from starlette.datastructures import Headers, MutableHeaders
from starlette.types import ASGIApp, Message, Receive, Scope, Send

from app.core.errors import internal_error_response

REQUEST_ID_HEADER = "X-Request-Id"
JOB_ID_HEADER = "X-Job-Id"
VALID_ID = re.compile(r"^[A-Za-z0-9._-]{1,128}$")
ACCESS_LOGGER_NAME = "barz_audio.access"
MS_PER_SECOND = 1000

logger = logging.getLogger(__name__)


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


def _valid_header(headers: Headers, name: str) -> str | None:
    value = headers.get(name)
    return value if value is not None and VALID_ID.fullmatch(value) else None


class RequestContextMiddleware:
    """Outermost middleware: binds the request id for every log line, echoes it on every
    response (500s included), writes the access log line and turns crashes into problem+json."""

    def __init__(self, app: ASGIApp) -> None:
        self.app = app

    async def __call__(self, scope: Scope, receive: Receive, send: Send) -> None:
        if scope["type"] != "http":
            await self.app(scope, receive, send)
            return
        headers = Headers(scope=scope)
        supplied = _valid_header(headers, REQUEST_ID_HEADER)
        context = RequestContext(
            request_id=supplied or uuid.uuid4().hex,
            request_id_supplied=supplied is not None,
            job_id=_valid_header(headers, JOB_ID_HEADER),
        )
        scope.setdefault("state", {})["context"] = context
        token = request_context_var.set(context)
        started = time.perf_counter()
        status = {"code": 500, "started": False}

        async def send_with_id(message: Message) -> None:
            if message["type"] == "http.response.start":
                status["code"] = message["status"]
                status["started"] = True
                MutableHeaders(scope=message)[REQUEST_ID_HEADER] = context.request_id
            await send(message)

        try:
            await self.app(scope, receive, send_with_id)
        except Exception:
            logger.exception("unhandled exception")
            if status["started"]:
                raise

            await internal_error_response()(scope, receive, send_with_id)
        finally:
            fields: dict[str, object] = {
                "method": scope.get("method"),
                "route": scope.get("path"),
                "status": status["code"],
                "duration_ms": round((time.perf_counter() - started) * MS_PER_SECOND, 2),
                **context.log_fields,
            }
            if context.step_timings_ms:
                fields["steps_ms"] = context.step_timings_ms
            logging.getLogger(ACCESS_LOGGER_NAME).info("request", extra={"fields": fields})
            request_context_var.reset(token)
