"""Delivery: pure computation from the signal, alignment and grid results (no audio read)."""

import itertools
import json
from dataclasses import dataclass, field

import numpy as np

from app.analysis.delivery import timing
from app.analysis.delivery.schemas import (
    BarTiming,
    BreathPlan,
    DeliverySummary,
    DoubleSync,
    Pause,
    Pronunciation,
    PronunciationSummary,
    TakeDeliveryRequest,
    TakeDeliveryResponse,
    WordTiming,
)
from app.analysis.version import ANALYZER_VERSION, params_hash
from app.core.context import CallContext

VOWEL_SEARCH_MS = (-60.0, 120.0)
UNCLEAR_CONFIDENCE = 0.35
MUFFLED_BELOW_MEDIAN_DB = 6.0
MIN_PAUSE_MS = 200.0
LONG_RUN_S = 10.0
REST_MS = 1000.0
MID_BAR_SHARE = 0.25
SYLLABLE_SPAN_PAD_MS = 50.0
SYLLABLE_FLAG_MIN = 2
SYLLABLE_FLAG_SHARE = 0.2
PRONUNCIATION_MIN_ALIGNMENT = 0.5
PRONUNCIATION_MIN_WORDS = 10
WEAK_PHONE = 0.15
MUFFLED_WEAK_PHONE = 0.5
DOUBLE_WITHIN_MS = 30.0
DOUBLE_LOOSE_BAR_MS = 25.0
BLEED_NUDGE_MIN_MS = 5.0
MS_PER_MINUTE = 60_000.0


@dataclass
class Point:
    bar_ref: str
    occurrence: int
    index: int
    time_ms: float
    source: str
    confidence: float
    start_ms: float
    end_ms: float
    flags: list[str] = field(default_factory=list)
    ratio_db: float | None = None
    pronunciation: Pronunciation | None = None
    deviation: float | None = None
    step: float | None = None


def _vowel_onset(onsets: np.ndarray, start_ms: float, after_ms: float) -> float | None:
    lo, hi = start_ms + VOWEL_SEARCH_MS[0], start_ms + VOWEL_SEARCH_MS[1]
    inside = onsets[(onsets >= lo) & (onsets <= hi) & (onsets > after_ms)]
    return float(inside.min()) if inside.size else None


def _assign_vowel_onsets(starts_ms: list[float], onsets: np.ndarray) -> list[float | None]:
    """Each word's first vowel onset near its aligned start, taken in time order and strictly
    after the previous word's, so two words of a fast flow never share one onset."""
    assigned: list[float | None] = [None] * len(starts_ms)
    previous = -np.inf
    for index in sorted(range(len(starts_ms)), key=lambda i: starts_ms[i]):
        vowel = _vowel_onset(onsets, starts_ms[index], previous)
        if vowel is not None:
            assigned[index], previous = vowel, vowel
    return assigned


def _span_ratio(curve: np.ndarray, hop_ms: float, start_ms: float, end_ms: float) -> float | None:
    lo, hi = int(start_ms / hop_ms), max(int(start_ms / hop_ms) + 1, int(end_ms / hop_ms))
    window = curve[lo:hi]
    return float(np.mean(window)) if window.size else None


def _aligned_points(request: TakeDeliveryRequest, onsets: np.ndarray) -> list[Point]:
    assert request.alignment is not None  # noqa: S101
    placed = [
        (bar, word, word.start_ms)
        for bar in request.alignment.performed_bars
        for word in bar.words
        if word.status in ("aligned", "low_confidence") and word.start_ms is not None
    ]
    vowels = _assign_vowel_onsets([start for _, _, start in placed], onsets)
    points = []
    for (bar, word, start_ms), vowel in zip(placed, vowels, strict=True):
        points.append(
            Point(
                bar_ref=bar.bar_ref,
                occurrence=bar.occurrence,
                index=word.index,
                time_ms=vowel if vowel is not None else start_ms,
                source="vowel_onset" if vowel is not None else "aligned",
                confidence=word.confidence,
                start_ms=start_ms,
                end_ms=word.end_ms or start_ms,
            )
        )
    return points


def _fallback_points(request: TakeDeliveryRequest, grid: timing.GridLines | None) -> list[Point]:
    points = []
    for index, nucleus in enumerate(request.nuclei):
        located = grid.measure(nucleus.vowel_onset_ms + request.offset_ms) if grid else None
        measure = located[0] if located else 0
        points.append(
            Point(
                bar_ref=f"measure-{measure}",
                occurrence=1,
                index=index,
                time_ms=nucleus.vowel_onset_ms,
                source="vowel_onset",
                confidence=1.0,
                start_ms=nucleus.vowel_onset_ms,
                end_ms=nucleus.peak_ms,
            )
        )
    return points


def _pronunciation(
    request: TakeDeliveryRequest, points: list[Point]
) -> tuple[PronunciationSummary, dict[tuple[str, int, int], Pronunciation]]:
    alignment = request.alignment
    if alignment is None or alignment.method != "ctc":
        return PronunciationSummary(available=False, reason="no_alignment", flagged_words=0), {}
    if (alignment.mean_confidence or 0.0) < PRONUNCIATION_MIN_ALIGNMENT:
        summary = PronunciationSummary(
            available=False, reason="alignment_not_confident", flagged_words=0
        )
        return summary, {}
    confident = [p for p in points if p.confidence >= UNCLEAR_CONFIDENCE]
    if len(confident) < PRONUNCIATION_MIN_WORDS:
        return PronunciationSummary(available=False, reason="too_few_words", flagged_words=0), {}
    muffled = {(p.bar_ref, p.occurrence, p.index) for p in points if "muffled" in p.flags}
    verdicts: dict[tuple[str, int, int], Pronunciation] = {}
    for bar in alignment.performed_bars:
        for word in bar.words:
            key = (bar.bar_ref, bar.occurrence, word.index)
            if word.confidence < UNCLEAR_CONFIDENCE or not word.phones:
                continue
            weakest = min(word.phones, key=lambda phone: phone.confidence)
            different = (
                weakest.heard_ipa is not None and weakest.heard_ipa not in weakest.expected_ipa
            )
            is_muffled = key in muffled
            flag = (weakest.confidence < WEAK_PHONE and different) or (
                is_muffled and weakest.confidence < MUFFLED_WEAK_PHONE
            )
            verdicts[key] = Pronunciation(
                flag=flag,
                weakest_code=weakest.code,
                expected_ipa=weakest.expected_ipa,
                heard_ipa=weakest.heard_ipa,
                weakest_confidence=weakest.confidence,
                muffled=is_muffled,
            )
    flagged = sum(v.flag for v in verdicts.values())
    return PronunciationSummary(available=True, reason=None, flagged_words=flagged), verdicts


def _pauses(
    request: TakeDeliveryRequest, points: list[Point], grid: timing.GridLines | None
) -> list[Pause]:
    if request.alignment is not None and request.alignment.method == "ctc":
        spans = sorted((p.start_ms, p.end_ms, p.bar_ref) for p in points)
    else:
        spans = [(a.start_ms, a.end_ms, None) for a in request.activity]
    pauses = []
    for (_, end, ref), (start, _, _) in itertools.pairwise(spans):
        if start - end < MIN_PAUSE_MS:
            continue
        has_breath = any(b.start_ms < start and b.end_ms > end for b in request.breaths)
        located = grid.measure(end + request.offset_ms) if grid else None
        pauses.append(
            Pause(
                start_ms=round(end, 1),
                duration_ms=round(start - end, 1),
                measure=located[0] if located else None,
                beat_position=round(located[1], 2) if located else None,
                after_ref=ref,
                kind="breath" if has_breath else "silence",
            )
        )
    return pauses


def _longest_run_s(request: TakeDeliveryRequest) -> float:
    """The longest stretch without a detected breath or a rest: a quiet breath is easy to miss,
    but a second of silence is room to take one."""
    breaths = sorted(b.start_ms for b in request.breaths)
    runs: list[float] = []
    run_start: float | None = None
    last_end = 0.0
    for span in sorted(request.activity, key=lambda a: a.start_ms):
        if run_start is None:
            run_start = span.start_ms
        elif span.start_ms - last_end >= REST_MS or any(
            last_end <= b <= span.start_ms for b in breaths
        ):
            runs.append(last_end - run_start)
            run_start = span.start_ms
        last_end = span.end_ms
    if run_start is not None:
        runs.append(last_end - run_start)
    return round(max(runs, default=0.0) / 1000, 2)


def run_take_delivery(request: TakeDeliveryRequest, ctx: CallContext) -> TakeDeliveryResponse:
    with ctx.step("read_signal_data"):
        data = json.loads(ctx.storage.input_path(request.signal_data_key).read_text())
    curve = np.asarray(data["clarity_ratio_db"], dtype=np.float64)
    hop_ms = float(data["hop_ms"])
    grid = (
        timing.GridLines.build(request.grid.beats_ms, request.grid.downbeats_ms, request.grid.bpm)
        if request.grid
        else None
    )
    aligned = request.alignment is not None and request.alignment.method == "ctc"
    onsets = np.array([n.vowel_onset_ms for n in request.nuclei])
    points = _aligned_points(request, onsets) if aligned else _fallback_points(request, grid)
    for point in points:
        point.ratio_db = _span_ratio(
            curve, hop_ms, point.start_ms, max(point.end_ms, point.start_ms + hop_ms)
        )
    ratios = [p.ratio_db for p in points if p.ratio_db is not None]
    median_ratio = float(np.median(ratios)) if ratios else None
    for point in points:
        if aligned and point.confidence < UNCLEAR_CONFIDENCE:
            point.flags.append("unclear_to_aligner")
        if (
            aligned
            and point.ratio_db is not None
            and median_ratio is not None
            and (point.ratio_db < median_ratio - MUFFLED_BELOW_MEDIAN_DB)
        ):
            point.flags.append("muffled")
    pronunciation, verdicts = _pronunciation(request, points)
    for point in points:
        point.pronunciation = verdicts.get((point.bar_ref, point.occurrence, point.index))

    groups: dict[tuple[str, int], list[Point]] = {}
    for point in points:
        groups.setdefault((point.bar_ref, point.occurrence), []).append(point)
    subdivisions: dict[tuple[str, int], str] = {}
    if grid is not None:
        for key, members in groups.items():
            confident = [
                p.time_ms + request.offset_ms for p in members if p.confidence >= timing.CONFIDENT
            ]
            subdivisions[key] = timing.choose_subdivision(grid, confident)
            for point in members:
                measured = grid.deviation(point.time_ms + request.offset_ms, subdivisions[key])
                if measured:
                    point.deviation, point.step = measured
    confident_points = [
        p for p in points if p.confidence >= timing.CONFIDENT and p.deviation is not None
    ]
    deviations = np.array([p.deviation for p in confident_points], dtype=np.float64)
    pocket = float(np.median(deviations)) if deviations.size else None
    tightness = float(np.median(np.abs(deviations - pocket))) if pocket is not None else None
    straight_step = (60_000 / grid.bpm) / grid.per_beat("straight") if grid else None
    take_tol = timing.tolerance_ms(straight_step) if straight_step else None
    on_grid = (
        round(100 * float(np.mean(np.abs(deviations - pocket) <= take_tol)), 1)
        if pocket is not None and take_tol is not None
        else None
    )
    bars = _bars(request, groups, subdivisions, grid, pocket, onsets)
    words = [
        WordTiming(
            bar_ref=p.bar_ref,
            occurrence=p.occurrence,
            index=p.index,
            timing_point_ms=round(p.time_ms, 1),
            beat_time_ms=round(p.time_ms + request.offset_ms, 1),
            timing_source=p.source,  # type: ignore[arg-type]
            deviation_ms=round(p.deviation, 1) if p.deviation is not None else None,
            confidence=round(p.confidence, 3),
            clarity_flags=p.flags,  # type: ignore[arg-type]
            clarity_ratio_db=round(p.ratio_db, 1) if p.ratio_db is not None else None,
            pronunciation=p.pronunciation,
        )
        for p in points
    ]
    if aligned and request.alignment is not None:
        for unplaced in request.alignment.unplaced:
            words.append(
                WordTiming(
                    bar_ref=unplaced.bar_ref,
                    occurrence=0,
                    index=unplaced.index,
                    timing_point_ms=0.0,
                    beat_time_ms=0.0,
                    timing_source="aligned",
                    deviation_ms=None,
                    confidence=0.0,
                    clarity_flags=["unplaced"],
                    clarity_ratio_db=None,
                    pronunciation=None,
                )
            )
    beat_relative = (
        []
        if grid is None
        else [
            located
            for p in points
            if p.confidence >= timing.CONFIDENT
            and (located := _beat_relative(p, request, grid)) is not None
        ]
    )
    bar_start_latency = _bar_start_latency(
        _bar_start_offset(request, groups, grid), pocket, grid, beat_relative
    )
    nudge, reason = _nudge(request, pocket, tightness, bar_start_latency)
    rates = [b.rate_per_s for b in bars if b.rate_per_s is not None]
    minutes = request.duration_ms / MS_PER_MINUTE
    longest = _longest_run_s(request)
    return TakeDeliveryResponse(
        analysis_id=request.analysis_id,
        analyzer_version=ANALYZER_VERSION,
        params_hash=params_hash(
            "take_delivery", {"offset_ms": request.offset_ms, "role": request.role}
        ),
        timing_unit="bars" if aligned else "measures",
        grid_source=request.grid.source if request.grid else None,
        timing_skipped_reason=None if grid else "no_beat",
        summary=DeliverySummary(
            pocket_ms=_r(pocket),
            pocket_label=timing.pocket_label(pocket) if pocket is not None else None,  # type: ignore[arg-type]
            tightness_ms=_r(tightness),
            on_grid_pct=on_grid,
            tolerance_ms=_r(take_tol),
            delivered_rate=round(float(np.median(rates)), 2) if rates else None,
            confident_words=len(confident_points),
            suggested_nudge_ms=_r(nudge),
            nudge_reason=reason,  # type: ignore[arg-type]
        ),
        bars=bars,
        words=words,
        pauses=_pauses(request, points, grid),
        breath_plan=BreathPlan(
            breaths_per_minute=round(len(request.breaths) / max(minutes, 1e-9), 2),
            longest_run_s=longest,
            longest_run_flagged=longest > LONG_RUN_S,
            mid_bar_breaths=sum(b.mid_bar_breaths for b in bars),
        ),
        pronunciation=pronunciation,
        double_sync=_double_sync(request, points) if request.role == "double" else None,
    )


def _r(value: float | None, digits: int = 1) -> float | None:
    return round(value, digits) if value is not None else None


def _bars(
    request: TakeDeliveryRequest,
    groups: dict[tuple[str, int], list[Point]],
    subdivisions: dict[tuple[str, int], str],
    grid: timing.GridLines | None,
    pocket: float | None,
    onsets: np.ndarray,
) -> list[BarTiming]:
    bars = []
    for (ref, occurrence), members in groups.items():
        start = min(p.start_ms for p in members)
        end = max(p.end_ms for p in members)
        confident = [
            p for p in members if p.confidence >= timing.CONFIDENT and p.deviation is not None
        ]
        label, mean_rel, spread, drift = "unknown", None, None, None
        step = confident[0].step if confident else None
        if (
            grid is not None
            and pocket is not None
            and len(confident) >= timing.MIN_BAR_WORDS
            and step
        ):
            positions = [grid.beat_index(p.time_ms + request.offset_ms) or 0.0 for p in confident]
            label, mean_rel, spread, drift = timing.classify(
                [p.deviation for p in confident],
                positions,
                pocket,
                timing.tolerance_ms(step),  # type: ignore[misc]
            )
        lo, hi = start - SYLLABLE_SPAN_PAD_MS, end + SYLLABLE_SPAN_PAD_MS
        delivered = int(np.sum((onsets >= lo) & (onsets <= hi))) if onsets.size else 0
        duration_s = max((end - start) / 1000, 1e-3)
        written = request.written_syllables.get(ref)
        flag = written is not None and abs(delivered - written) >= max(
            SYLLABLE_FLAG_MIN, SYLLABLE_FLAG_SHARE * written
        )
        mid = sum(
            1
            for b in request.breaths
            if start <= b.start_ms <= end and end - b.start_ms > MID_BAR_SHARE * (end - start)
        )
        located = grid.measure(start + request.offset_ms) if grid else None
        bars.append(
            BarTiming(
                ref=ref,
                occurrence=occurrence,
                measure=located[0] if located else None,
                start_ms=round(start, 1),
                end_ms=round(end, 1),
                subdivision=subdivisions.get((ref, occurrence)),  # type: ignore[arg-type]
                grid_step_ms=_r(step),
                mean_rel_ms=_r(mean_rel),
                spread_ms=_r(spread),
                drift_ms_per_beat=_r(drift),
                bar_class=label,  # type: ignore[arg-type]
                confident_words=len(confident),
                written=written,
                delivered=delivered,
                rate_per_s=round(delivered / duration_s, 2) if delivered else None,
                syllable_flag=flag,
                mid_bar_breaths=mid,
            )
        )
    return bars


def _bar_start_offset(
    request: TakeDeliveryRequest,
    groups: dict[tuple[str, int], list[Point]],
    grid: timing.GridLines | None,
) -> tuple[float | None, float | None]:
    """Median and spread of each bar's first confident word against the nearest beat. Bars
    start near a beat, so a latency error shows here even when it exceeds half a grid step
    (the subdivision grid aliases an 80 ms shift to a few ms)."""
    if grid is None:
        return None, None
    offsets = []
    for members in groups.values():
        confident = [p for p in members if p.confidence >= timing.CONFIDENT]
        if not confident:
            continue
        first = min(confident, key=lambda p: p.time_ms)
        located = _beat_relative(first, request, grid)
        if located is not None:
            offsets.append(_wrap(*located))
    if len(offsets) < timing.MIN_BAR_WORDS:
        return None, None
    median = float(np.median(offsets))
    return median, float(np.median(np.abs(np.asarray(offsets) - median)))


def _wrap(offset_ms: float, step_ms: float) -> float:
    return offset_ms - round(offset_ms / step_ms) * step_ms


def _beat_relative(
    point: Point, request: TakeDeliveryRequest, grid: timing.GridLines
) -> tuple[float, float] | None:
    """(ms after the beat before the point, that beat's length), in beat time."""
    at = point.time_ms + request.offset_ms
    located = grid.locate(at)
    if located is None:
        return None
    k, period = located
    return at - float(grid.beats_ms[k]), period


def _on_beat_words(beat_relative: list[tuple[float, float]], shift_ms: float, tol_ms: float) -> int:
    return sum(
        abs(_wrap(relative - shift_ms, period)) <= tol_ms for relative, period in beat_relative
    )


def _bar_start_latency(
    bar_start: tuple[float | None, float | None],
    pocket: float | None,
    grid: timing.GridLines | None,
    beat_relative: list[tuple[float, float]],
) -> float | None:
    """The bar-start offset when it reads as latency: late (latency never makes a take early,
    so early bar starts are pickups), tight, agreeing with the pocket on the subdivision grid,
    and putting more words on the beat than the pocket does. The grid alone can't tell a late
    recording from bars that open a 16th after the beat; only latency also moves every word
    the artist put on a beat."""
    start_offset, start_spread = bar_start
    if (
        start_offset is None
        or start_spread is None
        or pocket is None
        or grid is None
        or start_offset <= timing.LATENCY_POCKET_MS
        or start_spread >= timing.LATENCY_TIGHTNESS_MS
    ):
        return None
    beat_ms = 60_000 / grid.bpm
    steps = [beat_ms / grid.per_beat(kind) for kind in ("straight", "triplet")]
    tol = timing.tolerance_ms(steps[0])
    agrees = any(abs(_wrap(start_offset, step) - pocket) <= tol for step in steps)
    if not agrees:
        return None
    on_beat_if_late = _on_beat_words(beat_relative, start_offset, tol)
    on_beat_in_pocket = _on_beat_words(beat_relative, pocket, tol)
    return start_offset if on_beat_if_late > on_beat_in_pocket else None


def _nudge(
    request: TakeDeliveryRequest,
    pocket: float | None,
    tightness: float | None,
    bar_start_latency: float | None,
) -> tuple[float | None, str | None]:
    bleed = request.bleed
    if (
        request.take_source == "recorded"
        and bleed is not None
        and bleed.detected
        and bleed.measured_offset_ms is not None
        and abs(bleed.measured_offset_ms - request.offset_ms) > BLEED_NUDGE_MIN_MS
    ):
        return bleed.measured_offset_ms - request.offset_ms, "beat_in_take"
    if (
        pocket is not None
        and tightness is not None
        and abs(pocket) > timing.LATENCY_POCKET_MS
        and tightness < timing.LATENCY_TIGHTNESS_MS
    ):
        return -pocket, "possible_latency_error"
    if bar_start_latency is not None:
        return -bar_start_latency, "possible_latency_error"
    return None, None


def _double_sync(request: TakeDeliveryRequest, points: list[Point]) -> DoubleSync:
    if request.main_reference is None:
        return DoubleSync(
            available=False,
            reason="no_best_main",
            median_abs_ms=None,
            within_30ms_pct=None,
            loose_bar_refs=[],
        )
    main = {
        (bar.bar_ref, bar.occurrence, w.index): w.beat_time_ms
        for bar in request.main_reference
        for w in bar.words
        if w.confidence >= timing.CONFIDENT
    }
    diffs: dict[str, list[float]] = {}
    for p in points:
        key = (p.bar_ref, p.occurrence, p.index)
        if p.confidence >= timing.CONFIDENT and key in main:
            diffs.setdefault(p.bar_ref, []).append(p.time_ms + request.offset_ms - main[key])
    flat = np.array([d for values in diffs.values() for d in values])
    if flat.size == 0:
        return DoubleSync(
            available=False,
            reason="no_shared_words",
            median_abs_ms=None,
            within_30ms_pct=None,
            loose_bar_refs=[],
        )
    return DoubleSync(
        available=True,
        reason=None,
        median_abs_ms=round(float(np.median(np.abs(flat))), 1),
        within_30ms_pct=round(100 * float(np.mean(np.abs(flat) <= DOUBLE_WITHIN_MS)), 1),
        loose_bar_refs=[
            ref for ref, values in diffs.items() if abs(np.mean(values)) > DOUBLE_LOOSE_BAR_MS
        ],
    )
