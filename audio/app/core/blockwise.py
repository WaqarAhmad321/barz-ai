"""Block-by-block forms of whole-signal sums that give the same numbers as the whole-array
code while holding one block of a 10-minute input at a time."""

from collections.abc import Iterable, Iterator

import numpy as np

BLOCK_SAMPLES = 1 << 20


def blocks(values: np.ndarray, size: int = BLOCK_SAMPLES) -> Iterator[np.ndarray]:
    for start in range(0, values.shape[0], size):
        yield values[start : start + size]


def squares(values: np.ndarray) -> Iterator[np.ndarray]:
    for block in blocks(values):
        yield block.astype(np.float64) ** 2


def prefix_sums(values: Iterable[np.ndarray], total: int) -> np.ndarray:
    """`np.concatenate([[0.0], np.cumsum(all_values)])` from float64 blocks, without the
    whole-signal temporaries."""
    out = np.empty(total + 1, dtype=np.float64)
    out[0] = 0.0
    position = 0
    for block in values:
        out[position : position + block.size + 1] = np.cumsum(
            np.concatenate(([out[position]], block))
        )
        position += block.size
    return out


def prefix_sums_at(values: Iterable[np.ndarray], indices: np.ndarray) -> np.ndarray:
    """`np.concatenate([[0.0], np.cumsum(all_values)])[indices]` for sorted `indices`, from
    float64 blocks. Each block is accumulated onto the previous running total in order, so
    the sums are bit-identical to the whole-array cumsum."""
    out = np.zeros(indices.size, dtype=np.float64)
    taken = int(np.searchsorted(indices, 0, side="right"))
    position = 0
    carry = 0.0
    for block in values:
        running = np.cumsum(np.concatenate(([carry], block)))
        end = position + block.size
        stop = int(np.searchsorted(indices, end, side="right"))
        out[taken:stop] = running[indices[taken:stop] - position]
        taken, position, carry = stop, end, float(running[-1])
    return out


def window_sums(values: Iterable[np.ndarray], starts: np.ndarray, length: int) -> np.ndarray:
    """Sum of each `length`-sample window starting at `starts` (sorted), as the difference of
    two running sums, exactly as the whole-array cumsum form computes it."""
    points = np.concatenate([starts, starts + length])
    order = np.argsort(points, kind="stable")
    sums = np.empty(points.size, dtype=np.float64)
    sums[order] = prefix_sums_at(values, points[order])
    return sums[starts.size :] - sums[: starts.size]
