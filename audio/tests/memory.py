"""Peak memory of one service call, measured in a freshly spawned process so earlier tests
and other calls never inflate the reading.

`ru_maxrss` is not used: Linux carries the parent's peak RSS across fork and exec, so a child
spawned from a large test process reports the parent's peak. The child's own high-water mark
(VmHWM) is reset after startup instead, so the reading is the call's peak RSS."""

import multiprocessing
from dataclasses import dataclass
from multiprocessing.queues import Queue
from pathlib import Path

from app.core.settings import Settings

KIB_PER_MIB = 1024
CALL_TIMEOUT_S = 900.0
PROC_STATUS = Path("/proc/self/status")
PROC_CLEAR_REFS = Path("/proc/self/clear_refs")
RESET_PEAK_RSS = "5"


@dataclass(frozen=True)
class CallMemory:
    status: int
    body: dict
    startup_mib: float
    peak_mib: float

    @property
    def growth_mib(self) -> float:
        return self.peak_mib - self.startup_mib


def _status_mib(field: str) -> float:
    for line in PROC_STATUS.read_text().splitlines():
        if line.startswith(f"{field}:"):
            return int(line.split()[1]) / KIB_PER_MIB
    raise RuntimeError(f"{PROC_STATUS} has no {field} line")


def _call(
    settings: Settings,
    with_models: bool,
    path: str,
    body: dict,
    headers: dict[str, str],
    results: "Queue[CallMemory]",
) -> None:
    from fastapi.testclient import TestClient

    from app.analysis.runtime import AnalysisModels, load_analysis_models
    from app.main import create_app

    loader = load_analysis_models if with_models else (lambda _: AnalysisModels())
    with TestClient(create_app(settings, load_models=loader)) as client:
        startup = _status_mib("VmRSS")
        PROC_CLEAR_REFS.write_text(RESET_PEAK_RSS)
        response = client.post(path, json=body, headers=headers)
        peak = _status_mib("VmHWM")
    results.put(CallMemory(response.status_code, response.json(), startup, peak))


def measure_call(
    settings: Settings,
    path: str,
    body: dict,
    headers: dict[str, str],
    *,
    with_models: bool = False,
) -> CallMemory:
    context = multiprocessing.get_context("spawn")
    results: Queue[CallMemory] = context.Queue()
    process = context.Process(
        target=_call, args=(settings, with_models, path, body, headers, results)
    )
    process.start()
    try:
        return results.get(timeout=CALL_TIMEOUT_S)
    finally:
        process.join()
