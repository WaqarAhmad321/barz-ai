from collections.abc import Iterator
from functools import lru_cache
from math import gcd

import numpy as np
import pyloudnorm
from numpy.typing import NDArray
from scipy import signal

from app.dsp.filters import OVERSAMPLE_FACTOR, Audio, oversample_fir
from app.dsp.models import Measurements

LUFS_BLOCK_S = 0.4
LUFS_HOP_S = 0.1
SHORT_TERM_S = 3.0
LUFS_OFFSET = -0.691
ABSOLUTE_GATE_LUFS = -70.0
RELATIVE_GATE_LU = -10.0
LRA_MIN_S = 3.0
LRA_HOP_S = SHORT_TERM_S * (1.0 - 0.97)
LRA_TRAILING_SILENCE_S = 1.5
LRA_RELATIVE_GATE_LU = -20.0
LRA_PERCENTILES = (10, 95)
K_SHELF_GAIN_DB = 4.0
K_SHELF_Q = 1 / np.sqrt(2)
K_SHELF_HZ = 1500.0
K_HIGHPASS_Q = 0.5
K_HIGHPASS_HZ = 38.0
CHUNK_SAMPLES = 1 << 18
TRUE_PEAK_CHUNK_SAMPLES = 1 << 18
NOISE_FLOOR_FRAME_S = 0.05
NOISE_FLOOR_PERCENTILE = 10
SIBILANCE_FRAME_SAMPLES = 1024
SIBILANCE_CHUNK_FRAMES = 1024
SIBILANCE_BAND_HZ = (5000.0, 10000.0)
SIBILANCE_PERCENTILE = 95
SIBILANCE_ACTIVE_RANGE_DB = 30.0
SIBILANCE_MIN_FRAMES = 10
POWER_FLOOR = 1e-20
MEASUREMENT_DECIMALS = 3


def power_db(power: NDArray[np.float64] | float) -> NDArray[np.float64]:
    return np.asarray(10.0 * np.log10(np.maximum(power, POWER_FLOOR)), dtype=np.float64)


def _channels(x: Audio) -> Audio:
    return np.atleast_2d(x)


@lru_cache(maxsize=8)
def k_weighting_sos(rate_hz: int) -> Audio:
    shelf = pyloudnorm.IIRfilter(K_SHELF_GAIN_DB, K_SHELF_Q, K_SHELF_HZ, rate_hz, "high_shelf")
    high_pass = pyloudnorm.IIRfilter(0.0, K_HIGHPASS_Q, K_HIGHPASS_HZ, rate_hz, "high_pass")
    sections = []
    for stage in (shelf, high_pass):
        b = np.asarray(stage.b, dtype=np.float64)
        a = np.asarray(stage.a, dtype=np.float64)
        sections.append(np.concatenate([b / a[0], a / a[0]]))
    return np.vstack(sections)


def array_chunks(x: Audio, chunk: int = CHUNK_SAMPLES) -> Iterator[Audio]:
    data = _channels(x)
    for start in range(0, data.shape[-1], chunk):
        yield data[:, start : start + chunk]


def k_weighted_energy(chunks: Iterator[Audio], rate_hz: int, sub_samples: int) -> Audio:
    """Channel-summed K-weighted energy per complete sub-block of the concatenated chunks."""
    sos = k_weighting_sos(rate_hz)
    state: Audio | None = None
    sums: list[Audio] = []
    carry = 0.0
    filled = 0
    for chunk in chunks:
        if chunk.shape[-1] == 0:
            continue
        if state is None:
            state = np.zeros((sos.shape[0], chunk.shape[0], 2))
        weighted, state = signal.sosfilt(sos, chunk, axis=-1, zi=state)
        power = np.einsum("ij,ij->j", weighted, weighted)
        head = min(sub_samples - filled, power.size)
        carry += float(power[:head].sum())
        filled += head
        if filled < sub_samples:
            continue
        sums.append(np.array([carry]))
        rest = power[head:]
        whole = rest.size // sub_samples
        sums.append(rest[: whole * sub_samples].reshape(whole, sub_samples).sum(axis=1))
        tail = rest[whole * sub_samples :]
        carry, filled = float(tail.sum()), tail.size
    if filled:
        sums.append(np.array([carry]))
    return np.concatenate(sums) if sums else np.zeros(0)


def block_energy(sub_energy: Audio, block: int, hop: int, sub: int, count: int) -> Audio:
    """Energy of `count` block-length windows every hop, from sub-block sums (block and hop are
    multiples of sub; the last sum may be a partial sub-block); past the end reads as silence."""
    per_block, per_hop = block // sub, hop // sub
    if count <= 0:
        return np.zeros(0)
    needed = (count - 1) * per_hop + per_block
    padded = np.zeros(max(needed, sub_energy.size))
    padded[: sub_energy.size] = sub_energy
    windows = np.lib.stride_tricks.sliding_window_view(padded[:needed], per_block)[::per_hop]
    return np.asarray(windows.sum(axis=1), dtype=np.float64)


def block_grid(rate_hz: int, block_s: float, hop_s: float) -> tuple[int, int, int]:
    block, hop = round(block_s * rate_hz), round(hop_s * rate_hz)
    return block, hop, gcd(block, hop)


def complete_block_count(length: int, block: int, hop: int) -> int:
    return 0 if length < block else (length - block) // hop + 1


def pyloudnorm_block_count(length: int, rate_hz: int, block_s: float, hop_s: float) -> int:
    """pyloudnorm's count: round((T - block) / hop) + 1, so a last block may run past the end."""
    if length < round(block_s * rate_hz):
        return 0
    return int(np.round((length / rate_hz - block_s) / hop_s)) + 1


def chunk_block_power(
    chunks: Iterator[Audio], rate_hz: int, block_s: float, hop_s: float, count: int
) -> NDArray[np.float64]:
    block, hop, sub = block_grid(rate_hz, block_s, hop_s)
    return block_energy(k_weighted_energy(chunks, rate_hz, sub), block, hop, sub, count) / block


def block_power(
    x: Audio,
    rate_hz: int,
    block_s: float = LUFS_BLOCK_S,
    hop_s: float = LUFS_HOP_S,
) -> NDArray[np.float64]:
    """Channel-summed mean square of the K-weighted signal per complete block from 0."""
    block, hop, _ = block_grid(rate_hz, block_s, hop_s)
    count = complete_block_count(_channels(x).shape[-1], block, hop)
    return chunk_block_power(array_chunks(x), rate_hz, block_s, hop_s, count)


def loudness_of(power: NDArray[np.float64]) -> NDArray[np.float64]:
    with np.errstate(divide="ignore"):
        return np.asarray(LUFS_OFFSET + 10.0 * np.log10(power), dtype=np.float64)


def block_loudness(
    x: Audio,
    rate_hz: int,
    block_s: float = LUFS_BLOCK_S,
    hop_s: float = LUFS_HOP_S,
) -> NDArray[np.float64]:
    return loudness_of(block_power(x, rate_hz, block_s, hop_s))


def gated_loudness(power: NDArray[np.float64]) -> float | None:
    """ITU-R BS.1770-4 gating of 400 ms blocks: absolute at -70 LUFS, then relative at -10 LU."""
    loudness = loudness_of(power)
    above = power[loudness >= ABSOLUTE_GATE_LUFS]
    if above.size == 0:
        return None
    relative = float(loudness_of(np.array([above.mean()]))[0]) + RELATIVE_GATE_LU
    gated = power[(loudness > relative) & (loudness > ABSOLUTE_GATE_LUFS)]
    if gated.size == 0:
        return None
    result = float(loudness_of(np.array([gated.mean()]))[0])
    return result if np.isfinite(result) and result >= ABSOLUTE_GATE_LUFS else None


def integrated_lufs(x: Audio, rate_hz: int) -> float | None:
    """ITU-R BS.1770-4 integrated loudness with pyloudnorm's blocks; None for silence or audio
    shorter than one block."""
    count = pyloudnorm_block_count(_channels(x).shape[-1], rate_hz, LUFS_BLOCK_S, LUFS_HOP_S)
    return gated_loudness(
        chunk_block_power(array_chunks(x), rate_hz, LUFS_BLOCK_S, LUFS_HOP_S, count)
    )


def short_term_max_lufs(x: Audio, rate_hz: int) -> float | None:
    loudness = block_loudness(x, rate_hz, SHORT_TERM_S, LUFS_HOP_S)
    valid = loudness[np.isfinite(loudness) & (loudness >= ABSOLUTE_GATE_LUFS)]
    return float(valid.max()) if valid.size else None


def _with_trailing_silence(x: Audio, rate_hz: int) -> Iterator[Audio]:
    yield from array_chunks(x)
    yield np.zeros((_channels(x).shape[0], round(LRA_TRAILING_SILENCE_S * rate_hz)))


def loudness_range_lu(x: Audio, rate_hz: int) -> float | None:
    """EBU Tech 3342 loudness range as pyloudnorm computes it: 3 s blocks every 90 ms over the
    signal plus 1.5 s of silence, gated at -70 LUFS and -20 LU, 10th to 95th percentile."""
    data = _channels(x)
    if data.shape[-1] < round(LRA_MIN_S * rate_hz):
        return None
    padded_length = data.shape[-1] + round(LRA_TRAILING_SILENCE_S * rate_hz)
    count = pyloudnorm_block_count(padded_length, rate_hz, SHORT_TERM_S, LRA_HOP_S)
    power = chunk_block_power(
        _with_trailing_silence(data, rate_hz), rate_hz, SHORT_TERM_S, LRA_HOP_S, count
    )
    loudness = loudness_of(power)
    absolute = loudness[loudness >= ABSOLUTE_GATE_LUFS]
    if absolute.size == 0:
        return None
    integrated = 10.0 * np.log10(float(np.mean(10.0 ** (absolute / 10.0))))
    relative = absolute[absolute >= integrated + LRA_RELATIVE_GATE_LU]
    if relative.size == 0:
        return None
    low, high = np.percentile(relative, LRA_PERCENTILES)
    return float(high - low)


def abs_peak(x: Audio) -> float:
    data = _channels(x)
    if data.size == 0:
        return 0.0
    return float(max(np.max(data), -np.min(data)))


def sample_peak_dbfs(x: Audio) -> float | None:
    peak = abs_peak(x)
    return float(20.0 * np.log10(peak)) if peak > 0 else None


def true_peak_linear(x: Audio) -> float:
    """Peak of the 4x oversampled signal (polyphase FIR), chunked to bound memory.

    The FIR rolls off just under Nyquist, so it can read full-band content slightly low; the
    reconstructed waveform passes through every sample, so the sample peak is a floor.
    """
    data = _channels(x)
    length = data.shape[-1]
    if length == 0:
        return 0.0
    taps = oversample_fir() * OVERSAMPLE_FACTOR
    delay = (taps.size - 1) // 2
    context = taps.size // OVERSAMPLE_FACTOR + 2
    peak = 0.0
    for start in range(0, length, TRUE_PEAK_CHUNK_SAMPLES):
        stop = min(start + TRUE_PEAK_CHUNK_SAMPLES, length)
        seg_start = max(0, start - context)
        seg_stop = min(length, stop + context)
        upsampled = signal.upfirdn(taps, data[:, seg_start:seg_stop], up=OVERSAMPLE_FACTOR, axis=-1)
        first = (start - seg_start) * OVERSAMPLE_FACTOR + delay
        last = (stop - seg_start) * OVERSAMPLE_FACTOR + delay
        if start == 0:
            first = 0
        if stop == length:
            last = upsampled.shape[-1]
        peak = max(peak, abs_peak(upsampled[:, first:last]))
    return max(peak, abs_peak(data))


def true_peak_dbtp(x: Audio) -> float | None:
    peak = true_peak_linear(x)
    return float(20.0 * np.log10(peak)) if peak > 0 else None


def correlation(x: Audio) -> float | None:
    data = _channels(x)
    if data.shape[0] < 2:
        return 1.0 if np.any(data) else None
    cross = left_power = right_power = 0.0
    for chunk in array_chunks(data):
        left = np.asarray(chunk[0], dtype=np.float64)
        right = np.asarray(chunk[1], dtype=np.float64)
        cross += float(np.dot(left, right))
        left_power += float(np.dot(left, left))
        right_power += float(np.dot(right, right))
    denominator = float(np.sqrt(left_power * right_power))
    if denominator == 0:
        return None
    return cross / denominator


def _rounded(value: float | None) -> float | None:
    return None if value is None else round(float(value), MEASUREMENT_DECIMALS)


def measure(x: Audio, rate_hz: int) -> Measurements:
    integrated = integrated_lufs(x, rate_hz)
    true_peak = true_peak_dbtp(x)
    plr = None if integrated is None or true_peak is None else true_peak - integrated
    return Measurements(
        integrated_lufs=_rounded(integrated),
        short_term_max_lufs=_rounded(short_term_max_lufs(x, rate_hz)),
        lra_lu=_rounded(loudness_range_lu(x, rate_hz)),
        true_peak_dbtp=_rounded(true_peak),
        sample_peak_dbfs=_rounded(sample_peak_dbfs(x)),
        plr_db=_rounded(plr),
        correlation=_rounded(correlation(x)),
        silent=integrated is None,
    )


def frame_power(x: Audio, frame: int) -> NDArray[np.float64]:
    """Mean square per frame of the channel mix; the last partial frame is zero-padded."""
    data = _channels(x)
    length = data.shape[-1]
    count = -(-length // frame)
    out = np.empty(count)
    step = max(1, CHUNK_SAMPLES // frame) * frame
    for start in range(0, length, step):
        chunk = np.asarray(data[:, start : start + step], dtype=np.float64)
        mono = chunk[0] if chunk.shape[0] == 1 else chunk.mean(axis=0)
        whole = mono.size // frame
        framed = mono[: whole * frame].reshape(whole, frame)
        first = start // frame
        out[first : first + whole] = np.einsum("ij,ij->i", framed, framed) / frame
        tail = mono[whole * frame :]
        if tail.size:
            out[first + whole] = float(np.dot(tail, tail)) / frame
    return out


def noise_floor_dbfs(x: Audio, rate_hz: int) -> float | None:
    """10th percentile of 50 ms RMS frames, as dBFS."""
    power = frame_power(x, round(NOISE_FLOOR_FRAME_S * rate_hz))
    power = power[power > 0]
    if power.size == 0:
        return None
    return round(float(power_db(np.percentile(power, NOISE_FLOOR_PERCENTILE))), 3)


def _band_and_full_energy(x: Audio, rate_hz: int) -> tuple[Audio, Audio]:
    data = _channels(x)
    count = data.shape[-1] // SIBILANCE_FRAME_SAMPLES
    window = np.hanning(SIBILANCE_FRAME_SAMPLES)
    freqs = np.fft.rfftfreq(SIBILANCE_FRAME_SAMPLES, 1.0 / rate_hz)
    in_band = (freqs >= SIBILANCE_BAND_HZ[0]) & (freqs < SIBILANCE_BAND_HZ[1])
    full, band = np.empty(count), np.empty(count)
    for first in range(0, count, SIBILANCE_CHUNK_FRAMES):
        last = min(first + SIBILANCE_CHUNK_FRAMES, count)
        chunk = np.asarray(
            data[:, first * SIBILANCE_FRAME_SAMPLES : last * SIBILANCE_FRAME_SAMPLES],
            dtype=np.float64,
        )
        mono = chunk[0] if chunk.shape[0] == 1 else chunk.mean(axis=0)
        frames = mono.reshape(last - first, SIBILANCE_FRAME_SAMPLES)
        spectrum = np.abs(np.fft.rfft(frames * window, axis=1)) ** 2
        full[first:last] = spectrum.sum(axis=1)
        band[first:last] = spectrum[:, in_band].sum(axis=1)
    return band, full


def sibilance_ratio_db(x: Audio, rate_hz: int) -> float | None:
    """95th percentile, over active frames, of 5-10 kHz energy relative to full-band energy."""
    band, full = _band_and_full_energy(x, rate_hz)
    if full.size == 0:
        return None
    level = power_db(full)
    active = (full > 0) & (level >= np.max(level) - SIBILANCE_ACTIVE_RANGE_DB)
    if int(active.sum()) < SIBILANCE_MIN_FRAMES:
        return None
    ratio = power_db(band[active] / full[active])
    return round(float(np.percentile(ratio, SIBILANCE_PERCENTILE)), 3)


def active_level_db(power_blocks: NDArray[np.float64], range_db: float = 15.0) -> float | None:
    """Mean power, as dB, of the blocks within range_db of the 95th-percentile block."""
    positive = power_blocks[power_blocks > 0]
    if positive.size == 0:
        return None
    levels = power_db(positive)
    top = float(np.percentile(levels, 95))
    active = positive[levels >= top - range_db]
    return float(power_db(float(active.mean())))
