import threading
from collections.abc import Iterator
from contextlib import contextmanager
from typing import Literal

from app.core.errors import busy_error

CallGroup = Literal["analysis", "render"]
ANALYSIS_CALLS_PER_WORKER = 1


class HeavyCallLimiter:
    """Per-worker slots for heavy calls in two groups, so analysis (ingest, analyze) and mix
    renders never queue behind each other: one analysis call and `render_slots` renders."""

    def __init__(self, render_slots: int) -> None:
        self.capacity: dict[CallGroup, int] = {
            "analysis": ANALYSIS_CALLS_PER_WORKER,
            "render": render_slots,
        }
        self._slots = {
            group: threading.BoundedSemaphore(size) for group, size in self.capacity.items()
        }

    @contextmanager
    def slot(self, group: CallGroup = "analysis") -> Iterator[None]:
        semaphore = self._slots[group]
        if not semaphore.acquire(blocking=False):
            raise busy_error()
        try:
            yield
        finally:
            semaphore.release()
