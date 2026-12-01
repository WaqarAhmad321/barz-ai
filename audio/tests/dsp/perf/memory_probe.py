"""Runs a /v1/dsp call in this process and prints its time and peak resident memory as JSON.

Usage: python -m tests.dsp.perf.memory_probe <path> <storage_dir> <body.json> [calls]. The peak
is reset after the app starts (Linux /proc/self/clear_refs), so it covers the calls plus the
process's resident baseline, as a DSP worker runs them. With several calls, `seconds` is their
median: a worker's steady-state latency, which neither its first call's warm-up nor one call
slowed by other load on the machine decides.
"""

import json
import statistics
import sys
import time
from pathlib import Path

from fastapi.testclient import TestClient

from app.analysis.runtime import AnalysisModels
from app.core.settings import Settings
from app.main import create_app

TOKEN = "m" * 40
KIB_PER_MIB = 1024


def _status_mib(field: str) -> float:
    for line in Path("/proc/self/status").read_text().splitlines():
        if line.startswith(f"{field}:"):
            return int(line.split()[1]) / KIB_PER_MIB
    raise RuntimeError(f"/proc/self/status has no {field}")


def main(path: str, storage_dir: str, body_path: str, calls: str = "1") -> None:
    root = Path(storage_dir)
    settings = Settings(
        audio_service_token=TOKEN,
        storage_dir=root,
        model_dir=root / "models",
        audio_threads_per_worker=2,
    )
    body = json.loads(Path(body_path).read_text())
    headers = {"X-Audio-Token": TOKEN, "X-Request-Id": "memory-probe"}
    with TestClient(create_app(settings, load_models=lambda _: AnalysisModels())) as client:
        baseline = _status_mib("VmRSS")
        Path("/proc/self/clear_refs").write_text("5")
        elapsed: list[float] = []
        for _ in range(int(calls)):
            started = time.perf_counter()
            response = client.post(path, json=body, headers=headers)
            elapsed.append(time.perf_counter() - started)
            if response.status_code != 200:
                break
        peak = _status_mib("VmHWM")
    print(
        json.dumps(
            {
                "status": response.status_code,
                "detail": None if response.status_code == 200 else response.text[:300],
                "baseline_mib": round(baseline, 1),
                "peak_mib": round(peak, 1),
                "seconds": round(statistics.median(elapsed), 2),
                "calls": [round(seconds, 2) for seconds in elapsed],
            }
        )
    )


if __name__ == "__main__":
    main(*sys.argv[1:5])
