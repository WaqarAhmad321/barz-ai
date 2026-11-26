import math
import os
from pathlib import Path

import numba
from threadpoolctl import threadpool_limits

CGROUP_CPU_MAX = Path("/sys/fs/cgroup/cpu.max")


def available_cpus() -> int:
    """CPUs this process may use: its affinity, capped by a cgroup v2 CPU quota (a container
    started with --cpus sees every host core but is throttled to the quota)."""
    cpus = len(os.sched_getaffinity(0))
    try:
        quota, period = CGROUP_CPU_MAX.read_text().split()
    except (OSError, ValueError):
        return cpus
    if quota == "max":
        return cpus
    return max(1, min(cpus, math.ceil(int(quota) / int(period))))


def pin_threads(threads: int) -> None:
    """Caps the BLAS, OpenMP and numba pools already loaded in this worker. The process entry
    sets OMP_NUM_THREADS and friends before any library loads; ONNX sessions get their own."""
    threadpool_limits(limits=threads)
    numba.set_num_threads(min(threads, numba.config.NUMBA_NUM_THREADS))
