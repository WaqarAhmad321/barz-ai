import logging
from collections.abc import Callable
from dataclasses import dataclass
from pathlib import Path

import numpy as np
import soxr

from app.analysis.align import trellis
from app.analysis.align.emissions import (
    ALIGN_SAMPLE_RATE,
    CTC_ONSET_LEAD_S,
    FRAME_S,
    EmissionModel,
    Window,
)
from app.analysis.align.schemas import (
    AlignModel,
    AlignWord,
    PerformedBar,
    PhoneOut,
    Repeated,
    TakeAlignRequest,
    TakeAlignResponse,
    UnplacedWord,
    WordOut,
)
from app.analysis.align.tokens import accepted_tokens, class_scores, token_ids
from app.analysis.runtime import ALIGNER_NAME, EMISSIONS_LOCK, AnalysisModels
from app.analysis.version import ANALYZER_VERSION, params_hash
from app.core.audio_files import read_mono
from app.core.context import CallContext
from app.core.deadline import Deadline
from app.core.exclusive import exclusive
from app.core.logging import log_event

logger = logging.getLogger(__name__)

CONFIDENT_WORD = 0.35
MIN_COVERAGE = 0.6
ACCEPT_MARGIN_PER_FRAME = 0.0
VAD_MARGIN_S = 0.5
ENERGETIC_RMS = 10 ** (-50 / 20)
MS = 1000.0


@dataclass(frozen=True)
class Occurrence:
    bar: int
    frames: np.ndarray


Pronunciations = list[list[str]]


def _usable_pronunciations(
    word: AlignWord, vocabulary: dict[str, int]
) -> list[tuple[list[str], list[tuple[int, ...]]]]:
    """Each pronunciation whose every phone the model can score, with its token groups."""
    usable = []
    for codes in word.pronunciations:
        groups = [tuple(token_ids(code, vocabulary)) for code in codes]
        if codes and all(groups):
            usable.append((list(codes), groups))
    return usable


def _word_specs(
    request: TakeAlignRequest, vocabulary: dict[str, int]
) -> tuple[list[trellis.BarSpec], list[list[int]], list[list[Pronunciations]]]:
    """Trellis bars, the phone classes they use, and each word's usable pronunciations; a
    word with none left is a wildcard."""
    classes: dict[tuple[int, ...], int] = {}
    sections: dict[str, int] = {}
    bars: list[trellis.BarSpec] = []
    codes_by_word: list[list[Pronunciations]] = []
    for bar in request.bars:
        words: list[trellis.WordSpec] = []
        bar_codes: list[Pronunciations] = []
        for word in bar.words:
            usable = _usable_pronunciations(word, vocabulary)
            variants = [
                [classes.setdefault(group, len(classes)) for group in groups]
                for _, groups in usable
            ]
            words.append(
                trellis.WordSpec(
                    classes=variants[0] if variants else None,
                    optional=word.optional,
                    alternatives=tuple(variants[1:]),
                )
            )
            bar_codes.append([codes for codes, _ in usable])
        bars.append(
            trellis.BarSpec(
                section=sections.setdefault(bar.section_ref, len(sections)), words=words
            )
        )
        codes_by_word.append(bar_codes)
    ordered = sorted(classes.items(), key=lambda item: item[1])
    return bars, [list(group) for group, _ in ordered], codes_by_word


def _fallback(
    request: TakeAlignRequest, reason: str, model: AlignModel | None
) -> TakeAlignResponse:
    return TakeAlignResponse(
        analysis_id=request.analysis_id,
        analyzer_version=ANALYZER_VERSION,
        params_hash=_hash(),
        model=model,
        method="onset_fallback",
        failure_reason=reason,  # type: ignore[arg-type]
        coverage=0.0,
        mean_confidence=None,
        margin_per_frame=None,
        performed_bars=[],
        unplaced=[],
        skipped_bar_refs=[],
        repeated=[],
    )


def _hash() -> str:
    return params_hash(
        "take_align",
        {
            "wildcard_cost": trellis.WILDCARD_COST,
            "skip_bar_cost": trellis.SKIP_BAR_COST,
            "repeat_cost": trellis.REPEAT_COST,
            "optional_skip_cost": trellis.OPTIONAL_SKIP_COST,
            "min_unsung_word_cost": trellis.MIN_UNSUNG_WORD_COST,
            "min_coverage": MIN_COVERAGE,
            "accept_margin": ACCEPT_MARGIN_PER_FRAME,
            "ctc_onset_lead_s": CTC_ONSET_LEAD_S,
        },
    )


def _speech_windows(models: AnalysisModels, audio: np.ndarray) -> Callable[[Window], bool]:
    """Runs the aligner only on windows with speech: Silero VAD finds it, and any window
    with real energy is kept too, so a vocal style the VAD misses is never skipped."""
    if models.vad is None:
        return lambda _window: True
    regions = models.vad.regions(audio)

    def include(window: Window) -> bool:
        start, end = window.start / ALIGN_SAMPLE_RATE, window.end / ALIGN_SAMPLE_RATE
        if any(r.start_s - VAD_MARGIN_S < end and r.end_s + VAD_MARGIN_S > start for r in regions):
            return True
        chunk = audio[window.start : window.end].astype(np.float64)
        return chunk.size > 0 and float(np.sqrt(np.mean(chunk**2))) > ENERGETIC_RMS

    return include


def _deadline_checked(
    include: Callable[[Window], bool], deadline: Deadline
) -> Callable[[Window], bool]:
    """Checks the caller's deadline before every window, so a long take stops between
    windows instead of after the whole emissions pass."""

    def checked(window: Window) -> bool:
        deadline.check("emissions")
        return include(window)

    return checked


def _occurrences(graph: trellis.Graph, states: np.ndarray) -> list[Occurrence]:
    bar_of = np.array(graph.bar)[states]
    word_of = np.array(graph.word)[states]
    gap_states = set(graph.gaps)
    occurrences: list[Occurrence] = []
    current_bar, last_word, frames = -1, -1, []
    for t, (bar, word, state) in enumerate(zip(bar_of, word_of, states, strict=True)):
        if state in gap_states or bar < 0:
            continue
        restarted = bar == current_bar and word >= 0 and word < last_word
        if bar != current_bar or restarted:
            if frames:
                occurrences.append(Occurrence(current_bar, np.array(frames)))
            current_bar, last_word, frames = int(bar), -1, []
        frames.append(t)
        if word >= 0:
            last_word = int(word)
    if frames:
        occurrences.append(Occurrence(current_bar, np.array(frames)))
    return occurrences


def _read_16k(path: Path) -> tuple[np.ndarray, int]:
    """The take at the aligner's rate and its duration; the 48 kHz copy is not kept."""
    audio, rate = read_mono(path)
    audio16 = np.asarray(soxr.resample(audio, rate, ALIGN_SAMPLE_RATE), dtype=np.float32)
    return audio16, round(audio.size / rate * MS)


def run_take_align(
    request: TakeAlignRequest, ctx: CallContext, models: AnalysisModels
) -> TakeAlignResponse:
    entry = models.entries.get(ALIGNER_NAME)
    model = (
        AlignModel(name=entry.source, revision=entry.revision, variant=entry.variant)
        if entry
        else None
    )
    if models.aligner is None:
        log_event(logger, "aligner_unavailable", problems=models.problems)
        return _fallback(request, "model_error", model)
    vocabulary = models.aligner.vocabulary
    bars, classes, codes = _word_specs(request, vocabulary)
    if not classes:
        return _fallback(request, "no_lyrics", model)
    with ctx.step("read"):
        audio16, duration_ms = _read_16k(ctx.storage.input_path(request.input_key))
    ctx.log(input_duration_ms=duration_ms, bars=len(bars))
    with ctx.step("emissions"), exclusive(EMISSIONS_LOCK, ctx.deadline, "emissions"):
        include = _deadline_checked(_speech_windows(models, audio16), ctx.deadline)
        log_posteriors = models.aligner.log_posteriors(audio16, include)
    with ctx.step("viterbi"):
        blank = log_posteriors[:, models.aligner.blank_id]
        wild = log_posteriors.max(axis=1) - trellis.WILDCARD_COST
        scores = class_scores(log_posteriors, classes)
        graph = trellis.build_graph(bars)
        path = trellis.viterbi(graph, scores, blank, wild, len(bars))
    speech_frames = int(np.sum(log_posteriors.argmax(axis=1) != models.aligner.blank_id))
    margin = (path.score - trellis.baseline_score(blank, wild)) / max(speech_frames, 1)
    performed = _performed_bars(
        request, graph, path.states, scores, log_posteriors, codes, models.aligner
    )
    best_confidence: dict[tuple[int, int], float] = {}
    for bar_index, bar_out in performed:
        for word in bar_out.words:
            if word.status != "wildcard" and word.start_ms is not None:
                key = (bar_index, word.index)
                best_confidence[key] = max(best_confidence.get(key, 0.0), word.confidence)
    written = [
        (b, w) for b, bar in enumerate(bars) for w, word in enumerate(bar.words) if word.classes
    ]
    covered = sum(best_confidence.get(key, 0.0) >= CONFIDENT_WORD for key in written)
    coverage = covered / max(len(written), 1)
    placed = [best_confidence[key] for key in written if key in best_confidence]
    visits = [bar_index for bar_index, _ in performed]
    unplaced = [
        UnplacedWord(bar_ref=request.bars[b].ref, index=w)
        for b, w in written
        if (b, w) not in best_confidence
    ]
    method_ok = coverage >= MIN_COVERAGE and margin >= ACCEPT_MARGIN_PER_FRAME
    return TakeAlignResponse(
        analysis_id=request.analysis_id,
        analyzer_version=ANALYZER_VERSION,
        params_hash=_hash(),
        model=model,
        method="ctc" if method_ok else "onset_fallback",
        failure_reason=None if method_ok else "low_coverage",
        coverage=round(coverage, 3),
        mean_confidence=round(float(np.mean(placed)), 3) if placed else None,
        margin_per_frame=round(float(margin), 3),
        performed_bars=[bar_out for _, bar_out in performed],
        unplaced=unplaced,
        skipped_bar_refs=[request.bars[b].ref for b in range(len(bars)) if b not in visits],
        repeated=[
            Repeated(bar_ref=request.bars[b].ref, occurrences=visits.count(b))
            for b in sorted(set(visits))
            if visits.count(b) > 1
        ],
    )


def _performed_bars(
    request: TakeAlignRequest,
    graph: trellis.Graph,
    states: np.ndarray,
    scores: np.ndarray,
    log_posteriors: np.ndarray,
    codes: list[list[Pronunciations]],
    aligner: EmissionModel,
) -> list[tuple[int, PerformedBar]]:
    inverse = {index: token for token, index in aligner.vocabulary.items()}
    lead_s = aligner.onset_lead_s
    kind = np.array(graph.kind)
    cls = np.array(graph.cls)
    word_of = np.array(graph.word)
    phone_of = np.array(graph.phone)
    variant_of = np.array(graph.variant)
    seen: dict[int, int] = {}
    performed: list[tuple[int, PerformedBar]] = []
    for occurrence in _occurrences(graph, states):
        frames = occurrence.frames
        occupied = states[frames]
        words: list[WordOut] = []
        for w, pronunciations in enumerate(codes[occurrence.bar]):
            in_word = frames[(word_of[occupied] == w) & (kind[occupied] != trellis.BLANK)]
            if not pronunciations:
                words.append(
                    WordOut(
                        index=w,
                        start_ms=_ms(in_word, 0, lead_s),
                        end_ms=_ms(in_word, 1),
                        confidence=0.0,
                        status="wildcard",
                        phones=[],
                    )
                )
                continue
            if in_word.size == 0:
                words.append(
                    WordOut(
                        index=w,
                        start_ms=None,
                        end_ms=None,
                        confidence=0.0,
                        status="unplaced",
                        phones=[],
                    )
                )
                continue
            emitted = scores[in_word, cls[states[in_word]]]
            confidence = float(np.exp(emitted.mean()))
            sung = int(np.bincount(variant_of[states[in_word]]).argmax())
            phones = []
            for p, code in enumerate(pronunciations[sung]):
                at = in_word[
                    (phone_of[states[in_word]] == p) & (variant_of[states[in_word]] == sung)
                ]
                if at.size == 0:
                    phones.append(
                        PhoneOut(code=code, expected_ipa=_ipa(code), heard_ipa=None, confidence=0.0)
                    )
                    continue
                mean = log_posteriors[at].mean(axis=0)
                mean[aligner.blank_id] = -np.inf
                phones.append(
                    PhoneOut(
                        code=code,
                        expected_ipa=_ipa(code),
                        heard_ipa=inverse.get(int(np.argmax(mean))),
                        confidence=round(float(np.exp(scores[at, cls[states[at]]].mean())), 3),
                    )
                )
            words.append(
                WordOut(
                    index=w,
                    start_ms=_ms(in_word, 0, lead_s),
                    end_ms=_ms(in_word, 1),
                    confidence=round(confidence, 3),
                    status="aligned" if confidence >= CONFIDENT_WORD else "low_confidence",
                    phones=phones,
                )
            )
        seen[occurrence.bar] = seen.get(occurrence.bar, 0) + 1
        performed.append(
            (
                occurrence.bar,
                PerformedBar(
                    bar_ref=request.bars[occurrence.bar].ref,
                    occurrence=seen[occurrence.bar],
                    start_ms=round(frames[0] * FRAME_S * MS, 1),
                    end_ms=round((frames[-1] + 1) * FRAME_S * MS, 1),
                    words=words,
                ),
            )
        )
    return performed


def _ipa(code: str) -> list[str]:
    return list(accepted_tokens(code))


def _ms(frames: np.ndarray, edge: int, lead_s: float = 0.0) -> float | None:
    if frames.size == 0:
        return None
    frame = frames[0] if edge == 0 else frames[-1] + 1
    return round(max(0.0, float(frame) * FRAME_S - lead_s) * MS, 1)
