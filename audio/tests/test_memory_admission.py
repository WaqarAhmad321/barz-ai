import subprocess
import sys
import threading
import time
from collections.abc import Iterator
from pathlib import Path

import pytest
from fastapi import APIRouter
from fastapi.testclient import TestClient

from app.analysis.runtime import AnalysisModels
from app.core import memory
from app.core.auth import PROTECTED
from app.core.context import Context
from app.core.deadline import Deadline
from app.core.errors import MEMORY_BUSY_RETRY_AFTER_SECONDS
from app.core.exclusive import host_lock
from app.core.settings import Settings
from app.main import create_app

OVER_ANY_BUDGET_MIB = 1e9
HOLD_S = 0.3

HOLDER = """
import fcntl, sys, time
handle = open(sys.argv[1], "a")
fcntl.flock(handle, fcntl.LOCK_EX)
print("locked", flush=True)
time.sleep(30)
"""


@pytest.fixture
def lock_path(tmp_path: Path, monkeypatch: pytest.MonkeyPatch) -> Path:
    path = tmp_path / "heavy-memory.lock"
    monkeypatch.setattr(memory, "HEAVY_MEMORY_LOCK", path)
    return path


@pytest.fixture
def large_client(settings: Settings, lock_path: Path) -> Iterator[TestClient]:
    app = create_app(settings, load_models=lambda _: AnalysisModels())
    router = APIRouter(prefix="/v1/test", dependencies=PROTECTED)

    @router.post("/large")
    def large(ctx: Context, growth_mib: float) -> dict[str, str]:
        with ctx.memory(growth_mib), ctx.heavy():
            return {"status": "done"}

    app.include_router(router)
    with TestClient(app) as client:
        yield client


@pytest.fixture
def other_worker(lock_path: Path) -> Iterator[subprocess.Popen[str]]:
    """Another process on the host holding the heavy-memory lock."""
    holder = subprocess.Popen(
        [sys.executable, "-c", HOLDER, str(lock_path)], stdout=subprocess.PIPE, text=True
    )
    assert holder.stdout is not None
    assert holder.stdout.readline().strip() == "locked"
    yield holder
    holder.kill()
    holder.wait()


def _deadline_in(seconds: float) -> str:
    return str(int((time.time() + seconds) * 1000))


def test_call_within_the_budget_runs_while_another_worker_holds_the_lock(
    large_client: TestClient,
    headers: dict[str, str],
    other_worker: subprocess.Popen[str],
    monkeypatch: pytest.MonkeyPatch,
) -> None:
    monkeypatch.setattr(memory, "CALL_BUDGET_MIB", OVER_ANY_BUDGET_MIB)
    response = large_client.post("/v1/test/large?growth_mib=0", headers=headers)
    assert response.status_code == 200


def test_over_budget_call_answers_busy_when_another_worker_keeps_the_lock(
    large_client: TestClient, headers: dict[str, str], other_worker: subprocess.Popen[str]
) -> None:
    started = time.monotonic()
    response = large_client.post(
        f"/v1/test/large?growth_mib={OVER_ANY_BUDGET_MIB}",
        headers={**headers, "X-Deadline-Ms": _deadline_in(1.6)},
    )
    assert response.status_code == 503
    assert response.json()["code"] == "busy"
    assert response.headers["retry-after"] == str(MEMORY_BUSY_RETRY_AFTER_SECONDS)
    assert time.monotonic() - started < 1.6


def test_over_budget_call_waits_for_the_lock_then_runs(
    large_client: TestClient, headers: dict[str, str], lock_path: Path
) -> None:
    taken, release = threading.Event(), threading.Event()

    def hold() -> None:
        with host_lock(lock_path, lambda: None):
            taken.set()
            release.wait()

    holder = threading.Thread(target=hold)
    holder.start()
    taken.wait()
    threading.Timer(HOLD_S, release.set).start()
    started = time.monotonic()
    response = large_client.post(
        f"/v1/test/large?growth_mib={OVER_ANY_BUDGET_MIB}", headers=headers
    )
    holder.join()
    assert response.status_code == 200
    assert time.monotonic() - started >= HOLD_S


def test_admission_gives_up_before_the_callers_deadline() -> None:
    now = time.time()
    assert memory.admission_cutoff(Deadline(None)) == pytest.approx(
        now + memory.ADMISSION_WAIT_S, abs=0.5
    )
    in_five = Deadline(int((now + 5) * 1000))
    assert memory.admission_cutoff(in_five) == pytest.approx(
        now + 5 - memory.REPLY_MARGIN_S, abs=0.5
    )
