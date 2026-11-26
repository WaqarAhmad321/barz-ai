"""Peak memory of one service call, measured in a freshly spawned process so earlier tests
and other calls never inflate the reading."""

import multiprocessing
import resource
from dataclasses import dataclass
from multiprocessing.queues import Queue

from app.core.settings import Settings

KIB_PER_MIB = 1024
CALL_TIMEOUT_S = 900.0


@dataclass(frozen=True)
class CallMemory:
    status: int
    body: dict
    startup_mib: float
    peak_mib: float

    @property
    def growth_mib(self) -> float:
        return self.peak_mib - self.startup_mib


def _peak_mib() -> float:
    return resource.getrusage(resource.RUSAGE_SELF).ru_maxrss / KIB_PER_MIB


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
        startup = _peak_mib()
        response = client.post(path, json=body, headers=headers)
        peak = _peak_mib()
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
