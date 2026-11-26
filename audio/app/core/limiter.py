import threading
from collections.abc import Iterator
from contextlib import contextmanager

from app.core.errors import busy_error


class HeavyCallLimiter:
    """One heavy call (ingest, analyze, dsp) at a time per worker process."""

    def __init__(self) -> None:
        self._lock = threading.Lock()

    @property
    def busy(self) -> bool:
        return self._lock.locked()

    @contextmanager
    def slot(self) -> Iterator[None]:
        if not self._lock.acquire(blocking=False):
            raise busy_error()
        try:
            yield
        finally:
            self._lock.release()
