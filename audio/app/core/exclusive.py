import fcntl
import time
from collections.abc import Iterator
from contextlib import contextmanager
from pathlib import Path

from app.core.deadline import Deadline

LOCK_POLL_S = 0.05


@contextmanager
def exclusive(lock_path: Path, deadline: Deadline, step: str) -> Iterator[None]:
    """Holds an exclusive lock shared by every worker process on this host. It polls instead
    of blocking, so the caller's deadline still applies while another worker holds it."""
    with lock_path.open("a") as handle:
        while True:
            try:
                fcntl.flock(handle, fcntl.LOCK_EX | fcntl.LOCK_NB)
                break
            except BlockingIOError:
                deadline.check(step)
                time.sleep(LOCK_POLL_S)
        try:
            yield
        finally:
            fcntl.flock(handle, fcntl.LOCK_UN)
