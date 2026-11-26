"""Mastering (spec §6.7): tone, glue, width, clipper, then a bracketed loudness search into a
true-peak-checked BrickwallLimiter."""

from collections.abc import Callable
from dataclasses import dataclass

import numpy as np
from pedalboard import BrickwallLimiter, HighShelfFilter, LowShelfFilter

from app.dsp.chain import measured_reduction
from app.dsp.dynamic_band import compressor_settings, linked_compress
from app.dsp.errors import DspError, DspErrorCode
from app.dsp.filters import (
    Audio,
    butter_sos,
    db_to_gain,
    oversampled_residual,
    run_plugins,
    zero_phase,
)
from app.dsp.meters import frame_power, integrated_lufs, power_db, true_peak_dbtp, true_peak_linear
from app.dsp.models import MasterPlan, MasterResult, StageReport

SUBSONIC_HZ = 25.0
ZERO_PHASE_ORDER = 2
TILT_HZ = 1000.0
LOW_SHELF_HZ = 100.0
AIR_SHELF_HZ = 12000.0
SHELF_Q = 0.707
GLUE_RATIO = 2.0
GLUE_ATTACK_MS = 30.0
GLUE_RELEASE_MS = 150.0
GLUE_FRAME_S = 0.1
GLUE_PERCENTILE = 90
GLUE_RANGE_DB = 3.0
GLUE_MAX_REDUCTION_DB = 20.0
CLIPPER_MAX_REDUCTION_DB = 2.0
CLIPPER_AUTO_TARGETS = frozenset({"loud", "club"})
LIMITER_RELEASE_MS = 60.0
LIMITER_LOOKAHEAD_MS = 5.0
SEARCH_TOLERANCE_LU = 0.1
MAX_SEARCH_PASSES = 8
PEAK_REDUCTION_BOUND_DB = 8.0
PEAK_REDUCTION_BOUND_CLIPPER_DB = 10.0
CEILING_MARGIN_DB = 0.05
MAX_CEILING_CORRECTIONS = 2
FINAL_TRIM_MARGIN_DB = 0.01
TARGET_TOLERANCE_LU = 0.5
SILENT_DETAIL = "The mix is silent, so there is nothing to master. Unmute a track or the beat."
REPORT_DECIMALS = 2


def _round(value: float) -> float:
    return round(float(value), REPORT_DECIMALS)


def _mid_side(x: Audio) -> tuple[Audio, Audio]:
    return (x[0] + x[1]) / 2.0, (x[0] - x[1]) / 2.0


def _left_right(mid: Audio, side: Audio) -> Audio:
    return np.vstack([mid + side, mid - side])


def clipper_enabled(plan: MasterPlan) -> bool:
    return plan.clipper == "on" or (plan.clipper == "auto" and plan.target in CLIPPER_AUTO_TARGETS)


def clip_peaks(x: Audio) -> tuple[Audio, float]:
    """4x oversampled hard clip at the true peak minus 2 dB, added to x as the clipped-off part
    only, so audio that doesn't clip passes untouched; returns the peak reduction."""
    before = true_peak_linear(x)
    if before == 0:
        return x, 0.0
    level = before * db_to_gain(-CLIPPER_MAX_REDUCTION_DB)
    clipped = oversampled_residual(x, lambda up: np.clip(up, -level, level))
    clipped += x
    after = true_peak_linear(clipped)
    return clipped, max(0.0, float(20.0 * np.log10(before / after)))


def tone_and_dynamics(x: Audio, plan: MasterPlan, rate_hz: int, report: list[StageReport]) -> Audio:
    shaped = zero_phase(butter_sos(ZERO_PHASE_ORDER, SUBSONIC_HZ, rate_hz, "highpass"), x)
    mid, side = _mid_side(shaped)
    if plan.mono_bass_hz is not None:
        side = zero_phase(
            butter_sos(ZERO_PHASE_ORDER, float(plan.mono_bass_hz), rate_hz, "highpass"), side
        )
    shaped = _left_right(mid, side)
    shelves = [
        LowShelfFilter(TILT_HZ, -plan.tilt_db / 2.0, SHELF_Q),
        HighShelfFilter(TILT_HZ, plan.tilt_db / 2.0, SHELF_Q),
        LowShelfFilter(LOW_SHELF_HZ, plan.low_db, SHELF_Q),
        HighShelfFilter(AIR_SHELF_HZ, plan.air_db, SHELF_Q),
    ]
    shaped = run_plugins(shaped, rate_hz, shelves)
    if plan.glue > 0:
        power = frame_power(shaped, round(GLUE_FRAME_S * rate_hz))
        audible = power[power > 0]
        reference = (
            float(power_db(float(np.percentile(audible, GLUE_PERCENTILE)))) if audible.size else 0.0
        )
        threshold = min(reference - plan.glue / 100.0 * GLUE_RANGE_DB, 0.0)
        settings = compressor_settings(
            threshold, GLUE_RATIO, GLUE_ATTACK_MS, GLUE_RELEASE_MS, GLUE_MAX_REDUCTION_DB
        )
        glued = linked_compress(shaped, rate_hz, settings).audio
        average, maximum = measured_reduction(shaped, glued)
        report.append(
            StageReport(
                stage="glue",
                applied=True,
                gain_db=_round(threshold),
                reduction_avg_db=_round(average),
                reduction_max_db=_round(maximum),
            )
        )
        shaped = glued
    else:
        report.append(StageReport(stage="glue", applied=False))
    if plan.width != 0:
        mid, side = _mid_side(shaped)
        shaped = _left_right(mid, side * (1.0 + plan.width / 100.0))
    return shaped


def limit(x: Audio, gain_db: float, ceiling_db: float, rate_hz: int, true_peak: bool) -> Audio:
    limiter = BrickwallLimiter(
        ceiling_db=ceiling_db,
        release_ms=LIMITER_RELEASE_MS,
        lookahead_ms=LIMITER_LOOKAHEAD_MS,
        true_peak=true_peak,
    )
    return run_plugins(x * db_to_gain(gain_db), rate_hz, [limiter])


@dataclass(frozen=True)
class GainSearch:
    gain_db: float
    loudness: float | None
    passes: int


def search_gain(
    x: Audio,
    rate_hz: int,
    target_lufs: float,
    ceiling_db: float,
    min_gain_db: float,
    max_gain_db: float,
) -> GainSearch:
    """Bracketed Illinois search for the limiter input gain that hits the loudness target.

    Loudness through a limiter is non-linear and falls again past a few dB of limiting, so the
    gain is bounded by peak reduction. When neither the linear estimate nor the bound reaches
    the target, a golden-section search over [min_gain_db, max_gain_db] (from where limiting
    starts to the bound) finds the loudest point, which can sit below the linear estimate.
    """
    unity = integrated_lufs(x, rate_hz)
    if unity is None:
        raise DspError(DspErrorCode.SILENT_INPUT, SILENT_DETAIL)
    seen: list[tuple[float, float]] = []

    def error(gain_db: float) -> float:
        loudness = integrated_lufs(limit(x, gain_db, ceiling_db, rate_hz, true_peak=False), rate_hz)
        value = (loudness if loudness is not None else unity + gain_db) - target_lufs
        seen.append((gain_db, value))
        return value

    def best() -> GainSearch:
        gain, value = min(seen, key=lambda item: abs(item[1]))
        return GainSearch(float(gain), float(value + target_lufs), len(seen))

    low = min(target_lufs - unity, max_gain_db)
    f_low = error(low)
    if abs(f_low) <= SEARCH_TOLERANCE_LU:
        return best()
    high, f_high = (max_gain_db, error(max_gain_db)) if low < max_gain_db else (low, f_low)
    if f_high <= 0:
        loudest = _loudest_point(error, min(min_gain_db, low), max_gain_db, seen)
        if loudest is None:
            return best()
        high, f_high = loudest
        under = [(gain, value) for gain, value in seen if value < 0 and gain < high]
        low, f_low = max(under) if under else (min_gain_db, error(min_gain_db))
    side = 0
    while len(seen) < MAX_SEARCH_PASSES:
        gain = (low * f_high - high * f_low) / (f_high - f_low)
        f_gain = error(gain)
        if abs(f_gain) <= SEARCH_TOLERANCE_LU:
            break
        if f_gain > 0:
            high, f_high = gain, f_gain
            if side == 1:
                f_low /= 2.0
            side = 1
        else:
            low, f_low = gain, f_gain
            if side == -1:
                f_high /= 2.0
            side = -1
    return best()


GOLDEN = (np.sqrt(5.0) - 1.0) / 2.0


def _loudest_point(
    error: Callable[[float], float], low: float, high: float, seen: list[tuple[float, float]]
) -> tuple[float, float] | None:
    """Golden-section search for the loudest gain in [low, high]; a point over the target
    becomes the top of a bracket for the Illinois search."""
    a, b = low, high
    c, d = b - GOLDEN * (b - a), a + GOLDEN * (b - a)
    f_c, f_d = error(c), error(d)
    while len(seen) < MAX_SEARCH_PASSES:
        over = [(gain, value) for gain, value in ((c, f_c), (d, f_d)) if value > 0]
        if over:
            return min(over)
        if abs(max(f_c, f_d)) <= SEARCH_TOLERANCE_LU:
            return None
        if f_c > f_d:
            b, d, f_d = d, c, f_c
            c = b - GOLDEN * (b - a)
            f_c = error(c)
        else:
            a, c, f_c = c, d, f_d
            d = a + GOLDEN * (b - a)
            f_d = error(d)
    over = [(gain, value) for gain, value in ((c, f_c), (d, f_d)) if value > 0]
    return min(over) if over else None


@dataclass(frozen=True)
class MasterRender:
    audio: Audio
    result: MasterResult
    stage_report: list[StageReport]


def master(x: Audio, plan: MasterPlan, rate_hz: int) -> MasterRender:
    """x is the full mix at the output rate, stereo."""
    stereo = np.atleast_2d(x)
    if stereo.shape[0] == 1:
        stereo = np.vstack([stereo[0], stereo[0]])
    if integrated_lufs(stereo, rate_hz) is None:
        raise DspError(DspErrorCode.SILENT_INPUT, SILENT_DETAIL)
    report: list[StageReport] = []
    shaped = tone_and_dynamics(stereo, plan, rate_hz, report)
    clipper_db = 0.0
    if clipper_enabled(plan):
        shaped, clipper_db = clip_peaks(shaped)
        report.append(
            StageReport(stage="clipper", applied=True, reduction_max_db=_round(clipper_db))
        )
    else:
        report.append(StageReport(stage="clipper", applied=False))
    pre_peak = true_peak_dbtp(shaped)
    if pre_peak is None:
        raise DspError(DspErrorCode.SILENT_INPUT, SILENT_DETAIL)
    bound = PEAK_REDUCTION_BOUND_CLIPPER_DB if clipper_enabled(plan) else PEAK_REDUCTION_BOUND_DB
    limiting_starts_db = plan.ceiling_dbtp - pre_peak
    search = search_gain(
        shaped,
        rate_hz,
        plan.target_lufs,
        plan.ceiling_dbtp,
        limiting_starts_db,
        limiting_starts_db + bound,
    )
    ceiling = plan.ceiling_dbtp
    out = limit(shaped, search.gain_db, ceiling, rate_hz, true_peak=True)
    passes = search.passes + 1
    peak = true_peak_dbtp(out)
    corrections = 0
    while peak is not None and peak > plan.ceiling_dbtp and corrections < MAX_CEILING_CORRECTIONS:
        ceiling -= peak - plan.ceiling_dbtp + CEILING_MARGIN_DB
        out = limit(shaped, search.gain_db, ceiling, rate_hz, true_peak=True)
        passes += 1
        corrections += 1
        peak = true_peak_dbtp(out)
    if peak is not None and peak > plan.ceiling_dbtp:
        out = out * db_to_gain(plan.ceiling_dbtp - peak - FINAL_TRIM_MARGIN_DB)
        peak = true_peak_dbtp(out)
    achieved = integrated_lufs(out, rate_hz)
    reached = achieved is not None and abs(achieved - plan.target_lufs) <= TARGET_TOLERANCE_LU
    result = MasterResult(
        target_lufs=plan.target_lufs,
        achieved_lufs=None if achieved is None else round(achieved, 3),
        target_reached=reached,
        gain_db=round(search.gain_db, 3),
        limiter_peak_reduction_db=round(max(0.0, pre_peak + search.gain_db - ceiling), 3),
        clipper_db=round(clipper_db, 3),
        passes=passes,
        ceiling_dbtp=plan.ceiling_dbtp,
        true_peak_dbtp=None if peak is None else round(peak, 3),
    )
    return MasterRender(out, result, report)
