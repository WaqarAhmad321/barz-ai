"""ITU-R BS.1770-4 loudness, EBU Tech 3342 loudness range and 4x oversampled true peak.

Whole-signal measurements run block by block (filter state carried across blocks), so a
10-minute stereo input never needs float64 copies of the whole signal; the numbers are the
same as one pass over the whole array, and integrated loudness matches pyloudnorm exactly."""

import math
import warnings
from collections.abc import Iterator

import numpy as np
import pyloudnorm
from scipy import signal

from app.core.blockwise import BLOCK_SAMPLES, blocks, window_sums

ABSOLUTE_GATE_LUFS = -70.0
RELATIVE_GATE_LU = -10.0
LRA_RELATIVE_GATE_LU = -20.0
LRA_LOW_PERCENTILE = 10
LRA_HIGH_PERCENTILE = 95
MOMENTARY_WINDOW_S = 0.4
SHORT_TERM_WINDOW_S = 3.0
CURVE_HOP_S = 0.1
LOUDNESS_OFFSET = -0.691
GATE_BLOCK_S = 0.4
GATE_OVERLAP = 0.75
CHANNEL_GAINS = (1.0, 1.0, 1.0, 1.41, 1.41)
TRUE_PEAK_OVERSAMPLING = 4
TRUE_PEAK_CHUNK = 1 << 18
TRUE_PEAK_PAD = 64
SILENT_DB = -120.0

FilterStage = tuple[np.ndarray, np.ndarray, float]


def _as_2d(samples: np.ndarray) -> np.ndarray:
    return samples[:, None] if samples.ndim == 1 else samples


def to_db(value: float, floor_db: float = SILENT_DB) -> float:
    return 20 * math.log10(value) if value > 0 else floor_db


def power_to_lufs(power: np.ndarray) -> np.ndarray:
    with np.errstate(divide="ignore"):
        return LOUDNESS_OFFSET + 10 * np.log10(power)


def _filter_stages(sample_rate: int) -> list[FilterStage]:
    return [
        (stage.b, stage.a, stage.passband_gain)
        for stage in pyloudnorm.Meter(sample_rate)._filters.values()
    ]


def _initial_states(stages: list[FilterStage]) -> list[np.ndarray]:
    return [np.zeros(max(len(a), len(b)) - 1) for b, a, _ in stages]


def integrated_lufs(samples: np.ndarray, sample_rate: int) -> float | None:
    """Gated integrated loudness, None for silence or under 0.4 s."""
    data = _as_2d(samples)
    if data.shape[0] < int(MOMENTARY_WINDOW_S * sample_rate):
        return None
    value = _gated_loudness(_gating_block_powers(data, sample_rate))
    return value if math.isfinite(value) and value > ABSOLUTE_GATE_LUFS else None


def _weighted_channel(channel: np.ndarray, sample_rate: int) -> np.ndarray:
    """pyloudnorm's K-weighting of one channel: each stage's output is cast back to the
    input's dtype, as pyloudnorm does by filtering into a copy of the input."""
    stages = _filter_stages(sample_rate)
    states = _initial_states(stages)
    out = np.empty(channel.shape, dtype=channel.dtype)
    for start in range(0, channel.size, BLOCK_SAMPLES):
        block = channel[start : start + BLOCK_SAMPLES]
        for index, (b, a, gain) in enumerate(stages):
            filtered, states[index] = signal.lfilter(b, a, block, zi=states[index])
            block = (gain * filtered).astype(channel.dtype)
        out[start : start + block.size] = block
    return out


def _gating_block_powers(data: np.ndarray, sample_rate: int) -> np.ndarray:
    """Mean square of each 400 ms gating block (75% overlap) per channel, with pyloudnorm's
    block bounds and sums, holding one weighted channel at a time."""
    step = 1.0 - GATE_OVERLAP
    duration_s = data.shape[0] / sample_rate
    count = int(np.round((duration_s - GATE_BLOCK_S) / (GATE_BLOCK_S * step))) + 1
    bounds = [
        (
            int(GATE_BLOCK_S * (j * step) * sample_rate),
            int(GATE_BLOCK_S * (j * step + 1) * sample_rate),
        )
        for j in range(count)
    ]
    return np.array(
        [_block_powers(data[:, channel], sample_rate, bounds) for channel in range(data.shape[1])]
    )


def _block_powers(
    channel: np.ndarray, sample_rate: int, bounds: list[tuple[int, int]]
) -> np.ndarray:
    weighted = _weighted_channel(channel, sample_rate)
    scale = 1.0 / (GATE_BLOCK_S * sample_rate)
    return np.array(
        [scale * np.sum(np.square(weighted[lo:hi])) for lo, hi in bounds], dtype=np.float64
    )


def _channel_sum(values: np.ndarray | list[float]) -> float:
    gains = CHANNEL_GAINS[: len(values)]
    return float(np.sum([gain * value for gain, value in zip(gains, values, strict=True)]))


def _gated_loudness(powers: np.ndarray) -> float:
    """BS.1770-4 absolute then relative gating over block powers, in pyloudnorm's order of
    operations so the result matches it exactly."""
    with warnings.catch_warnings():
        warnings.simplefilter("ignore")
        block_lufs = [
            LOUDNESS_OFFSET + 10.0 * np.log10(_channel_sum(column)) for column in powers.T
        ]
        loud = [j for j, level in enumerate(block_lufs) if level >= ABSOLUTE_GATE_LUFS]
        relative_gate = (
            LOUDNESS_OFFSET
            + 10.0 * np.log10(_channel_sum([np.mean([row[j] for j in loud]) for row in powers]))
            + RELATIVE_GATE_LU
        )
        gated = [
            j
            for j, level in enumerate(block_lufs)
            if level > relative_gate and level > ABSOLUTE_GATE_LUFS
        ]
        gated_powers = np.nan_to_num(np.array([np.mean([row[j] for j in gated]) for row in powers]))
        return float(LOUDNESS_OFFSET + 10.0 * np.log10(_channel_sum(gated_powers)))


def _k_weighted_power_blocks(samples: np.ndarray, sample_rate: int) -> Iterator[np.ndarray]:
    """Per-sample K-weighted power summed over channels (BS.1770 channel gains are 1 for L/R),
    one block at a time."""
    data = _as_2d(samples)
    stages = _filter_stages(sample_rate)
    states = [_initial_states(stages) for _ in range(data.shape[1])]
    for block in blocks(data):
        power = np.zeros(block.shape[0], dtype=np.float64)
        for channel in range(data.shape[1]):
            weighted = block[:, channel].astype(np.float64)
            for index, (b, a, _) in enumerate(stages):
                weighted, states[channel][index] = signal.lfilter(
                    b, a, weighted, zi=states[channel][index]
                )
            power += weighted * weighted
        yield power


def k_weighted_power(samples: np.ndarray, sample_rate: int) -> np.ndarray:
    power = np.empty(samples.shape[0], dtype=np.float64)
    position = 0
    for block in _k_weighted_power_blocks(samples, sample_rate):
        power[position : position + block.size] = block
        position += block.size
    return power


def _windowed(
    power_blocks: Iterator[np.ndarray],
    samples: int,
    sample_rate: int,
    window_s: float,
    hop_s: float,
) -> np.ndarray:
    window = round(window_s * sample_rate)
    if samples < window:
        return np.empty(0)
    starts = np.arange(window, samples + 1, round(hop_s * sample_rate)) - window
    mean_power = window_sums(power_blocks, starts, window) / window
    return power_to_lufs(np.maximum(mean_power, 0.0))


def windowed_lufs(
    power: np.ndarray, sample_rate: int, window_s: float, hop_s: float = CURVE_HOP_S
) -> np.ndarray:
    """Loudness of each `window_s` window every `hop_s`, windows ending at hop multiples."""
    return _windowed(blocks(power), power.size, sample_rate, window_s, hop_s)


def windowed_k_weighted_lufs(
    samples: np.ndarray, sample_rate: int, window_s: float, hop_s: float = CURVE_HOP_S
) -> np.ndarray:
    """`windowed_lufs(k_weighted_power(samples))` without holding the whole power signal."""
    return _windowed(
        _k_weighted_power_blocks(samples, sample_rate),
        samples.shape[0],
        sample_rate,
        window_s,
        hop_s,
    )


def loudness_range_lu(short_term: np.ndarray) -> float | None:
    gated = short_term[short_term >= ABSOLUTE_GATE_LUFS]
    if gated.size == 0:
        return None
    mean_power = np.mean(10 ** (gated / 10))
    relative = 10 * np.log10(mean_power) + LRA_RELATIVE_GATE_LU
    kept = gated[gated >= relative]
    if kept.size == 0:
        return None
    high, low = np.percentile(kept, [LRA_HIGH_PERCENTILE, LRA_LOW_PERCENTILE])
    return float(high - low)


def peak_amplitude(samples: np.ndarray) -> float:
    """max |x| without the full-size copy np.abs would make."""
    if samples.size == 0:
        return 0.0
    return max(float(np.max(samples)), -float(np.min(samples)))


def sample_peak_dbfs(samples: np.ndarray) -> float:
    return to_db(peak_amplitude(samples))


def true_peak_dbtp(samples: np.ndarray) -> float:
    """Inter-sample peak from 4x polyphase oversampling, in chunks to bound memory."""
    data = _as_2d(samples)
    peak = 0.0
    for channel in range(data.shape[1]):
        x = data[:, channel]
        for start in range(0, x.size, TRUE_PEAK_CHUNK):
            lo = max(0, start - TRUE_PEAK_PAD)
            hi = min(x.size, start + TRUE_PEAK_CHUNK + TRUE_PEAK_PAD)
            upsampled = signal.resample_poly(x[lo:hi].astype(np.float64), TRUE_PEAK_OVERSAMPLING, 1)
            keep_from = (start - lo) * TRUE_PEAK_OVERSAMPLING
            keep_to = (
                keep_from + (min(x.size, start + TRUE_PEAK_CHUNK) - start) * TRUE_PEAK_OVERSAMPLING
            )
            peak = max(peak, peak_amplitude(upsampled[keep_from:keep_to]))
    return to_db(max(peak, peak_amplitude(data)))
