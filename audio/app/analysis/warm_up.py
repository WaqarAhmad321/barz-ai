"""Runs the beat, take-signal and alignment pipelines once on a few seconds of synthetic audio
when a worker starts. librosa's numba kernels compile on first use, which otherwise adds about
30 seconds to the first real beat or take on a 2-CPU server."""

import logging
import tempfile
import time
from pathlib import Path

import numpy as np

from app.analysis.align.pipeline import run_take_align
from app.analysis.align.schemas import AlignBar, AlignWord, TakeAlignRequest
from app.analysis.beat.pipeline import run_beat_analysis
from app.analysis.beat.schemas import BeatAnalysisRequest, BeatOutputs
from app.analysis.runtime import AnalysisModels
from app.analysis.take.pipeline import run_take_signal
from app.analysis.take.schemas import SignalOutputs, TakeBeatInput, TakeSignalRequest
from app.core.audio_files import write_flac
from app.core.context import CallContext
from app.core.deadline import Deadline
from app.core.limiter import HeavyCallLimiter
from app.core.logging import log_event
from app.core.request_context import RequestContext
from app.core.settings import Settings
from app.core.storage import Storage

logger = logging.getLogger(__name__)

SAMPLE_RATE = 44_100
SECONDS = 10
BPM = 90
SYLLABLES_PER_BEAT = 2
FLAC_BIT_DEPTH = 24
ANALYSIS_ID = "warm-up"
WARM_UP_WORDS = [["M", "AE", "N"], ["T", "UU"], ["P", "AA", "R"], ["D", "I", "L"]]
MS_PER_SECOND = 1000


def _key(kind: str, index: int, ext: str) -> str:
    name = f"{index:032x}"
    return f"{kind}/{name[:2]}/{name}.{ext}"


def _drums() -> np.ndarray:
    samples = np.zeros(SAMPLE_RATE * SECONDS, dtype=np.float32)
    period = round(60 / BPM * SAMPLE_RATE)
    hit = np.arange(round(0.08 * SAMPLE_RATE)) / SAMPLE_RATE
    kick = (0.8 * np.exp(-hit * 40) * np.sin(2 * np.pi * 60 * hit)).astype(np.float32)
    for start in range(0, len(samples) - len(kick), period):
        samples[start : start + len(kick)] += kick
    return np.stack([samples, samples], axis=1)


def _voice() -> np.ndarray:
    samples = np.zeros(SAMPLE_RATE * SECONDS, dtype=np.float32)
    syllable = round(60 / BPM / SYLLABLES_PER_BEAT * SAMPLE_RATE)
    length = round(syllable * 0.7)
    t = np.arange(length) / SAMPLE_RATE
    envelope = np.sin(np.pi * np.arange(length) / length)
    for index, start in enumerate(range(0, len(samples) - length, syllable)):
        pitch = 160 + (index % 5) * 15
        samples[start : start + length] = 0.4 * envelope * np.sin(2 * np.pi * pitch * t)
    return samples


def _context(settings: Settings, storage: Storage) -> CallContext:
    return CallContext(
        settings=settings,
        storage=storage,
        deadline=Deadline(None),
        limiter=HeavyCallLimiter(render_slots=1),
        request=RequestContext(request_id=ANALYSIS_ID, request_id_supplied=False, job_id=None),
    )


def warm_up_pipelines(settings: Settings, models: AnalysisModels) -> None:
    started = time.perf_counter()
    with tempfile.TemporaryDirectory(prefix="barz-warm-up-") as root:
        storage = Storage(Path(root))
        beat_key, take_key = _key("beat", 1, "flac"), _key("take", 2, "flac")
        for key, samples in ((beat_key, _drums()), (take_key, _voice())):
            write_flac(samples, SAMPLE_RATE, storage.output_path(key), FLAC_BIT_DEPTH)
        ctx = _context(settings, storage)
        run_beat_analysis(
            BeatAnalysisRequest(
                analysis_id=ANALYSIS_ID,
                input_key=beat_key,
                outputs=BeatOutputs(data=_key("analysis", 3, "json")),
            ),
            ctx,
        )
        run_take_signal(
            TakeSignalRequest(
                analysis_id=ANALYSIS_ID,
                input_key=take_key,
                outputs=SignalOutputs(data=_key("analysis", 4, "json")),
                original_lossless=True,
                beat=TakeBeatInput(processing_key=beat_key, offset_ms=0),
            ),
            ctx,
        )
        if models.ready:
            words = [AlignWord(pronunciations=[codes]) for codes in WARM_UP_WORDS]
            run_take_align(
                TakeAlignRequest(
                    analysis_id=ANALYSIS_ID,
                    input_key=take_key,
                    bars=[AlignBar(ref="bar-1", section_ref="verse-1", words=words)],
                ),
                ctx,
                models,
            )
    elapsed_ms = round((time.perf_counter() - started) * MS_PER_SECOND)
    log_event(logger, "pipelines_warmed", duration_ms=elapsed_ms)
