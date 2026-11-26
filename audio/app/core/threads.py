import numba
from threadpoolctl import threadpool_limits


def pin_threads(threads: int) -> None:
    """Caps the BLAS, OpenMP and numba pools already loaded in this worker. The process entry
    sets OMP_NUM_THREADS and friends before any library loads; ONNX sessions get their own."""
    threadpool_limits(limits=threads)
    numba.set_num_threads(min(threads, numba.config.NUMBA_NUM_THREADS))
