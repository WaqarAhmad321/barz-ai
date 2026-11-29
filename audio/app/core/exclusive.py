import fcntl
import time
from collections.abc import Callable, Iterator
from contextlib import contextmanager
from pathlib import Path

from app.core.deadline import Deadline

LOCK_POLL_S = 0.05


@contextmanager
def host_lock(lock_path: Path, while_waiting: Callable[[], None]) -> Iterator[None]:
    """Holds an exclusive lock shared by every worker process on this host. It polls instead
    of blocking and calls `while_waiting` between tries, which raises to give up."""
    with lock_path.open("a") as handle:
        while True:
            try:
                fcntl.flock(handle, fcntl.LOCK_EX | fcntl.LOCK_NB)
                break
            except BlockingIOError:
                while_waiting()
                time.sleep(LOCK_POLL_S)
        try:
            yield
        finally:
            fcntl.flock(handle, fcntl.LOCK_UN)


@contextmanager
def exclusive(lock_path: Path, deadline: Deadline, step: str) -> Iterator[None]:
    """A host lock that gives up with 504 when the caller's deadline passes while waiting."""
    with host_lock(lock_path, lambda: deadline.check(step)):
        yield
