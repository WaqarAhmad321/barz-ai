from functools import lru_cache

import numpy as np
import pyloudnorm
from numpy.typing import NDArray
from scipy import signal

from app.dsp.filters import OVERSAMPLE_FACTOR, Audio, oversample_fir, sosfilt_flushed
from app.dsp.models import Measurements

LUFS_BLOCK_S = 0.4
LUFS_HOP_S = 0.1
SHORT_TERM_S = 3.0
LUFS_OFFSET = -0.691
ABSOLUTE_GATE_LUFS = -70.0
LRA_MIN_S = 3.0
K_SHELF_GAIN_DB = 4.0
K_SHELF_Q = 1 / np.sqrt(2)
K_SHELF_HZ = 1500.0
K_HIGHPASS_Q = 0.5
K_HIGHPASS_HZ = 38.0
TRUE_PEAK_CHUNK_SAMPLES = 1 << 18
NOISE_FLOOR_FRAME_S = 0.05
NOISE_FLOOR_PERCENTILE = 10
SIBILANCE_FRAME_SAMPLES = 1024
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


def block_power(
    x: Audio,
    rate_hz: int,
    block_s: float = LUFS_BLOCK_S,
    hop_s: float = LUFS_HOP_S,
) -> NDArray[np.float64]:
    """Channel-summed mean square of the K-weighted signal per block (blocks start at 0)."""
    data = _channels(x)
    block = round(block_s * rate_hz)
    hop = round(hop_s * rate_hz)
    if data.shape[-1] < block:
        return np.zeros(0)
    weighted = sosfilt_flushed(k_weighting_sos(rate_hz), data)
    cumulative = np.zeros((data.shape[0], data.shape[-1] + 1))
    np.cumsum(weighted * weighted, axis=-1, out=cumulative[:, 1:])
    starts = np.arange(0, data.shape[-1] - block + 1, hop)
    energy = cumulative[:, starts + block] - cumulative[:, starts]
    return np.asarray(energy.sum(axis=0) / block, dtype=np.float64)


def block_loudness(
    x: Audio,
    rate_hz: int,
    block_s: float = LUFS_BLOCK_S,
    hop_s: float = LUFS_HOP_S,
) -> NDArray[np.float64]:
    power = block_power(x, rate_hz, block_s, hop_s)
    with np.errstate(divide="ignore"):
        return np.asarray(LUFS_OFFSET + 10.0 * np.log10(power), dtype=np.float64)


def integrated_lufs(x: Audio, rate_hz: int) -> float | None:
    """ITU-R BS.1770-4 via pyloudnorm; None for silence or audio shorter than one block."""
    data = _channels(x)
    if data.shape[-1] < round(LUFS_BLOCK_S * rate_hz) or not np.any(data):
        return None
    loudness = float(pyloudnorm.Meter(rate_hz).integrated_loudness(data.T))
    if not np.isfinite(loudness) or loudness < ABSOLUTE_GATE_LUFS:
        return None
    return loudness


def short_term_max_lufs(x: Audio, rate_hz: int) -> float | None:
    loudness = block_loudness(x, rate_hz, SHORT_TERM_S, LUFS_HOP_S)
    valid = loudness[np.isfinite(loudness) & (loudness >= ABSOLUTE_GATE_LUFS)]
    return float(valid.max()) if valid.size else None


def loudness_range_lu(x: Audio, rate_hz: int) -> float | None:
    data = _channels(x)
    if data.shape[-1] < round(LRA_MIN_S * rate_hz) or not np.any(data):
        return None
    lra = float(pyloudnorm.Meter(rate_hz).loudness_range(data.T))
    return lra if np.isfinite(lra) else None


def sample_peak_dbfs(x: Audio) -> float | None:
    peak = float(np.max(np.abs(x))) if x.size else 0.0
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
        peak = max(peak, float(np.max(np.abs(upsampled[:, first:last]))))
    return max(peak, float(np.max(np.abs(data))))


def true_peak_dbtp(x: Audio) -> float | None:
    peak = true_peak_linear(x)
    return float(20.0 * np.log10(peak)) if peak > 0 else None


def correlation(x: Audio) -> float | None:
    data = _channels(x)
    if data.shape[0] < 2:
        return 1.0 if np.any(data) else None
    left, right = data[0], data[1]
    denominator = float(np.sqrt(np.dot(left, left) * np.dot(right, right)))
    if denominator == 0:
        return None
    return float(np.dot(left, right) / denominator)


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
    """Mean square per frame of a mono signal; the last partial frame is zero-padded."""
    count = -(-x.shape[-1] // frame)
    padded = np.zeros(count * frame)
    padded[: x.shape[-1]] = x
    framed = padded.reshape(count, frame)
    return np.asarray(np.mean(framed * framed, axis=1), dtype=np.float64)


def noise_floor_dbfs(x: Audio, rate_hz: int) -> float | None:
    """10th percentile of 50 ms RMS frames, as dBFS."""
    mono = _channels(x).mean(axis=0)
    power = frame_power(mono, round(NOISE_FLOOR_FRAME_S * rate_hz))
    power = power[power > 0]
    if power.size == 0:
        return None
    return round(float(power_db(np.percentile(power, NOISE_FLOOR_PERCENTILE))), 3)


def sibilance_ratio_db(x: Audio, rate_hz: int) -> float | None:
    """95th percentile, over active frames, of 5-10 kHz energy relative to full-band energy."""
    mono = _channels(x).mean(axis=0)
    count = mono.shape[-1] // SIBILANCE_FRAME_SAMPLES
    if count == 0:
        return None
    frames = mono[: count * SIBILANCE_FRAME_SAMPLES].reshape(count, SIBILANCE_FRAME_SAMPLES)
    spectrum = np.abs(np.fft.rfft(frames * np.hanning(SIBILANCE_FRAME_SAMPLES), axis=1)) ** 2
    freqs = np.fft.rfftfreq(SIBILANCE_FRAME_SAMPLES, 1.0 / rate_hz)
    in_band = (freqs >= SIBILANCE_BAND_HZ[0]) & (freqs < SIBILANCE_BAND_HZ[1])
    full = spectrum.sum(axis=1)
    band = spectrum[:, in_band].sum(axis=1)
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
