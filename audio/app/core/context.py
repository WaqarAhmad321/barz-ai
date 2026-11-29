import time
from collections.abc import Iterator
from contextlib import contextmanager
from dataclasses import dataclass
from typing import Annotated

from fastapi import Depends, Header, Request

from app.core.deadline import Deadline
from app.core.limiter import CallGroup, HeavyCallLimiter
from app.core.memory import memory_admission
from app.core.request_context import RequestContext
from app.core.settings import Settings
from app.core.storage import Storage

MS_PER_SECOND = 1000


@dataclass(frozen=True)
class CallContext:
    settings: Settings
    storage: Storage
    deadline: Deadline
    limiter: HeavyCallLimiter
    request: RequestContext

    @contextmanager
    def heavy(self, group: CallGroup = "analysis") -> Iterator[None]:
        self.deadline.check("start")
        with self.limiter.slot(group):
            yield

    @contextmanager
    def memory(self, growth_mib: float) -> Iterator[None]:
        """Memory admission for a call predicted to grow this worker by `growth_mib`."""
        with memory_admission(growth_mib, self.deadline) as admission:
            self.log(
                predicted_peak_mib=admission.predicted_peak_mib,
                memory_lock=admission.locked,
                memory_wait_ms=admission.waited_ms,
            )
            yield

    @contextmanager
    def step(self, name: str) -> Iterator[None]:
        self.deadline.check(name)
        started = time.perf_counter()
        try:
            yield
        finally:
            elapsed = (time.perf_counter() - started) * MS_PER_SECOND
            self.request.step_timings_ms[name] = round(elapsed, 1)

    def log(self, **fields: object) -> None:
        self.request.log_fields.update(fields)

    def timeout_s(self, cap_s: float) -> float:
        return self.deadline.timeout_s(cap_s)


def call_context(
    request: Request,
    x_deadline_ms: Annotated[str | None, Header()] = None,
) -> CallContext:
    state = request.app.state
    return CallContext(
        settings=state.settings,
        storage=state.storage,
        deadline=Deadline.from_header(x_deadline_ms),
        limiter=state.limiter,
        request=request.state.context,
    )


Context = Annotated[CallContext, Depends(call_context)]
