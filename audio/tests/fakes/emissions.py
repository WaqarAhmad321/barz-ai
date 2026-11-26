"""A fake phoneme model at the model edge: it emits planted phones at planted frames, so the
alignment pipeline (tokens, windows, trellis, words, acceptance) is tested with known answers."""

from collections.abc import Callable

import numpy as np

from app.analysis.align.emissions import SAMPLES_PER_FRAME, Window, frame_count
from app.analysis.align.tokens import NASAL_TOKENS, PHONE_TOKENS

BLANK = "<pad>"
PEAK_LOG_PROB = -0.05
FLOOR_LOG_PROB = -12.0


def vocabulary() -> dict[str, int]:
    tables = (*PHONE_TOKENS.values(), *NASAL_TOKENS.values())
    tokens = sorted({token for options in tables for token in options})
    return {BLANK: 0, **{token: index + 1 for index, token in enumerate(tokens)}}


class PlantedPhonemeModel:
    def __init__(self, timeline: list[tuple[float, str]]) -> None:
        self._vocabulary = vocabulary()
        self.timeline = timeline

    @property
    def vocabulary(self) -> dict[str, int]:
        return self._vocabulary

    @property
    def blank_id(self) -> int:
        return 0

    @property
    def onset_lead_s(self) -> float:
        return 0.0

    def log_posteriors(
        self, audio_16k: np.ndarray, include: Callable[[Window], bool] | None = None
    ) -> np.ndarray:
        frames = frame_count(audio_16k.size)
        out = np.full((frames, len(self._vocabulary)), FLOOR_LOG_PROB, dtype=np.float32)
        out[:, 0] = PEAK_LOG_PROB
        for time_s, token in self.timeline:
            frame = round(time_s * 16_000 / SAMPLES_PER_FRAME)
            if 0 <= frame < frames - 1:
                out[frame : frame + 2, :] = FLOOR_LOG_PROB
                out[frame : frame + 2, self._vocabulary[token]] = PEAK_LOG_PROB
        return out


def perform(
    words: list[list[str]], start_s: float, phone_s: float = 0.06
) -> tuple[list[tuple[float, str]], list[float]]:
    """Timeline for words spoken from `start_s`; returns it and each word's first-phone time."""
    timeline: list[tuple[float, str]] = []
    starts: list[float] = []
    at = start_s
    for codes in words:
        starts.append(at)
        for code in codes:
            timeline.append((at, PHONE_TOKENS[code.replace("'", "")][0]))
            at += phone_s
        at += phone_s
    return timeline, starts
