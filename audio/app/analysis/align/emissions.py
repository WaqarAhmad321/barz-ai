import json
from collections.abc import Callable
from dataclasses import dataclass
from pathlib import Path
from typing import Protocol

import numpy as np
import onnxruntime as ort

ALIGN_SAMPLE_RATE = 16_000
FRAME_S = 0.02
SAMPLES_PER_FRAME = 320
WINDOW_S = 20.0
CONTEXT_S = 0.5
NORMALISE_EPSILON = 1e-7
BLANK_TOKEN = "<pad>"  # noqa: S105
CTC_ONSET_LEAD_S = 0.03
RELEASE_SAMPLES = 1600


@dataclass(frozen=True)
class Window:
    start: int
    end: int
    keep_start: int
    keep_end: int


class EmissionModel(Protocol):
    """Frame-level CTC log posteriors (frames x vocabulary) for 16 kHz mono audio."""

    @property
    def vocabulary(self) -> dict[str, int]: ...

    @property
    def blank_id(self) -> int: ...

    @property
    def onset_lead_s(self) -> float:
        """How far a word's first emitting frame lags its acoustic onset."""
        ...

    def log_posteriors(
        self, audio_16k: np.ndarray, include: Callable[[Window], bool] | None = None
    ) -> np.ndarray: ...


def log_softmax(logits: np.ndarray) -> np.ndarray:
    shifted = logits - logits.max(axis=-1, keepdims=True)
    return shifted - np.log(np.exp(shifted).sum(axis=-1, keepdims=True))


def frame_count(samples: int) -> int:
    return int(np.ceil(samples / SAMPLES_PER_FRAME))


def plan_windows(samples: int) -> list[Window]:
    """20 s windows with 0.5 s of context each side; context frames are dropped when stitching."""
    window = int(WINDOW_S * ALIGN_SAMPLE_RATE)
    context = int(CONTEXT_S * ALIGN_SAMPLE_RATE)
    windows: list[Window] = []
    for keep_start in range(0, max(samples, 1), window):
        keep_end = min(samples, keep_start + window)
        windows.append(
            Window(
                start=max(0, keep_start - context),
                end=min(samples, keep_end + context),
                keep_start=keep_start,
                keep_end=keep_end,
            )
        )
    return windows


def stitch_windows(
    audio_16k: np.ndarray,
    vocabulary_size: int,
    run_window: Callable[[np.ndarray], np.ndarray],
    blank_id: int,
    include: Callable[[Window], bool],
) -> np.ndarray:
    total = frame_count(audio_16k.size)
    output = np.full((total, vocabulary_size), -1e4, dtype=np.float32)
    output[:, blank_id] = 0.0
    for window in plan_windows(audio_16k.size):
        if not include(window):
            continue
        posteriors = run_window(audio_16k[window.start : window.end])
        offset = window.keep_start // SAMPLES_PER_FRAME - window.start // SAMPLES_PER_FRAME
        keep = frame_count(window.keep_end - window.keep_start)
        first = window.keep_start // SAMPLES_PER_FRAME
        chunk = posteriors[offset : offset + keep]
        output[first : first + chunk.shape[0]] = chunk
    return output


class Wav2Vec2PhonemeModel:
    """facebook/wav2vec2-xlsr-53-espeak-cv-ft exported to ONNX: IPA phoneme CTC emissions."""

    def __init__(self, session: ort.InferenceSession, vocabulary: dict[str, int]) -> None:
        self._session = session
        self._vocabulary = vocabulary
        self._blank_id = vocabulary[BLANK_TOKEN]
        self._shrink_arena = ort.RunOptions()
        self._shrink_arena.add_run_config_entry("memory.enable_memory_arena_shrinkage", "cpu:0")

    @classmethod
    def from_files(cls, session: ort.InferenceSession, vocab_path: Path) -> "Wav2Vec2PhonemeModel":
        vocabulary = {str(k): int(v) for k, v in json.loads(vocab_path.read_text()).items()}
        return cls(session, vocabulary)

    @property
    def vocabulary(self) -> dict[str, int]:
        return self._vocabulary

    @property
    def blank_id(self) -> int:
        return self._blank_id

    @property
    def onset_lead_s(self) -> float:
        """CTC emits a phone's spike after it begins; measured against Montreal Forced Aligner
        word starts on LibriSpeech dev-clean (tests/analysis/test_real_alignment.py)."""
        return CTC_ONSET_LEAD_S

    def run_window(self, audio: np.ndarray) -> np.ndarray:
        centred = audio - audio.mean()
        normalised = centred / np.sqrt(centred.var() + NORMALISE_EPSILON)
        (logits,) = self._session.run(["logits"], {"input_values": normalised[None, :]})
        return log_softmax(logits[0].astype(np.float32))

    def release_arena(self) -> None:
        """ONNX Runtime keeps its CPU arena at the largest window's size (about 0.85 GB) after
        a pass; a tiny run with arena shrinkage hands it back, so an idle worker holds only the
        model while each pass still reuses the arena across its windows."""
        silence = np.zeros((1, RELEASE_SAMPLES), dtype=np.float32)
        self._session.run(["logits"], {"input_values": silence}, self._shrink_arena)

    def log_posteriors(
        self, audio_16k: np.ndarray, include: Callable[[Window], bool] | None = None
    ) -> np.ndarray:
        try:
            return stitch_windows(
                audio_16k.astype(np.float32),
                len(self._vocabulary),
                self.run_window,
                self._blank_id,
                include or (lambda _: True),
            )
        finally:
            self.release_arena()
