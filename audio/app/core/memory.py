"""Host-wide memory admission. A heavy call whose predicted peak (this worker's resident memory
now plus the call's predicted growth) exceeds the per-call budget takes the heavy-memory lock,
so two over-budget calls never run at once on the host, whichever workers they land on. One
that can't get the lock in time answers 503 `busy` and the server defers the job."""

import tempfile
import time
from collections.abc import Iterator
from contextlib import contextmanager
from dataclasses import dataclass
from pathlib import Path

from app.core.deadline import Deadline
from app.core.errors import memory_busy_error
from app.core.exclusive import host_lock

CALL_BUDGET_MIB = 1536.0
HEAVY_MEMORY_LOCK = Path(tempfile.gettempdir()) / "barz-audio-heavy-memory.lock"
ADMISSION_WAIT_S = 30.0
REPLY_MARGIN_S = 1.0
KIB_PER_MIB = 1024
PROC_STATUS = Path("/proc/self/status")


@dataclass(frozen=True)
class Admission:
    predicted_peak_mib: float
    locked: bool
    waited_ms: float


def resident_mib() -> float:
    for line in PROC_STATUS.read_text().splitlines():
        if line.startswith("VmRSS:"):
            return int(line.split()[1]) / KIB_PER_MIB
    raise RuntimeError(f"{PROC_STATUS} has no VmRSS line")


def admission_cutoff(deadline: Deadline) -> float:
    """Epoch seconds after which a waiting call gives up: the wait cap, or early enough before
    the caller's deadline that the 503 reaches it before it stops listening."""
    now = time.time()
    remaining = deadline.remaining_s()
    cap = now + ADMISSION_WAIT_S
    return cap if remaining is None else min(cap, now + remaining - REPLY_MARGIN_S)


@contextmanager
def memory_admission(growth_mib: float, deadline: Deadline) -> Iterator[Admission]:
    predicted = resident_mib() + growth_mib
    if predicted <= CALL_BUDGET_MIB:
        yield Admission(round(predicted), locked=False, waited_ms=0.0)
        return
    cutoff = admission_cutoff(deadline)

    def give_up_after_cutoff() -> None:
        if time.time() >= cutoff:
            raise memory_busy_error()

    started = time.perf_counter()
    with host_lock(HEAVY_MEMORY_LOCK, give_up_after_cutoff):
        waited_ms = round((time.perf_counter() - started) * 1000, 1)
        yield Admission(round(predicted), locked=True, waited_ms=waited_ms)
