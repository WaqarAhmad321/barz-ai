"""Grid arithmetic in beat time: deviations against straight or triplet subdivisions, the
pocket and tightness, and bar classes judged against the take's own pocket."""

from dataclasses import dataclass

import numpy as np

SLOW_BPM = 100.0
STRAIGHT_PER_BEAT = (4, 8)
TRIPLET_PER_BEAT = (3, 6)
TRIPLET_GAIN = 0.25
MIN_TOLERANCE_MS = 15.0
TOLERANCE_SHARE = 0.12
EXTEND_MEASURES = 2
BEATS_PER_MEASURE = 4
CONFIDENT = 0.5
MIN_BAR_WORDS = 3
ON_THE_BEAT_MS = 15.0
LATENCY_POCKET_MS = 60.0
LATENCY_TIGHTNESS_MS = 25.0


@dataclass(frozen=True)
class GridLines:
    beats_ms: np.ndarray
    first_downbeat_ms: float | None
    bpm: float

    @classmethod
    def build(cls, beats_ms: list[float], downbeats_ms: list[float], bpm: float) -> "GridLines":
        beats = np.asarray(beats_ms, dtype=np.float64)
        extra = EXTEND_MEASURES * BEATS_PER_MEASURE
        head = beats[0] - (beats[1] - beats[0]) * np.arange(extra, 0, -1)
        tail = beats[-1] + (beats[-1] - beats[-2]) * np.arange(1, extra + 1)
        return cls(
            np.concatenate([head, beats, tail]), downbeats_ms[0] if downbeats_ms else None, bpm
        )

    def per_beat(self, subdivision: str) -> int:
        slow = self.bpm < SLOW_BPM
        table = STRAIGHT_PER_BEAT if subdivision == "straight" else TRIPLET_PER_BEAT
        return table[1] if slow else table[0]

    def locate(self, beat_time_ms: float) -> tuple[int, float] | None:
        k = int(np.searchsorted(self.beats_ms, beat_time_ms, side="right")) - 1
        if k < 0 or k >= self.beats_ms.size - 1:
            return None
        return k, float(self.beats_ms[k + 1] - self.beats_ms[k])

    def deviation(self, beat_time_ms: float, subdivision: str) -> tuple[float, float] | None:
        located = self.locate(beat_time_ms)
        if located is None:
            return None
        k, period = located
        step = period / self.per_beat(subdivision)
        offset = beat_time_ms - self.beats_ms[k]
        return float(offset - round(offset / step) * step), step

    def measure(self, beat_time_ms: float) -> tuple[int, float] | None:
        """(measure number, beat position 0 to 4); measure 0 is the pickup."""
        located = self.locate(beat_time_ms)
        if located is None or self.first_downbeat_ms is None:
            return None
        k, period = located
        first = int(np.argmin(np.abs(self.beats_ms - self.first_downbeat_ms)))
        beats_from_one = k - first + (beat_time_ms - self.beats_ms[k]) / period
        if beats_from_one < 0:
            return 0, float(beats_from_one % BEATS_PER_MEASURE)
        return int(beats_from_one // BEATS_PER_MEASURE) + 1, float(
            beats_from_one % BEATS_PER_MEASURE
        )

    def beat_index(self, beat_time_ms: float) -> float | None:
        located = self.locate(beat_time_ms)
        if located is None:
            return None
        k, period = located
        return k + (beat_time_ms - self.beats_ms[k]) / period


def choose_subdivision(grid: GridLines, beat_times: list[float]) -> str:
    """Triplet when it lowers the bar's mean absolute deviation by at least 25%."""
    straight = [grid.deviation(t, "straight") for t in beat_times]
    triplet = [grid.deviation(t, "triplet") for t in beat_times]
    s = [abs(d[0]) for d in straight if d]
    t = [abs(d[0]) for d in triplet if d]
    if not s or not t:
        return "straight"
    return "triplet" if np.mean(t) <= (1 - TRIPLET_GAIN) * np.mean(s) else "straight"


def tolerance_ms(step_ms: float) -> float:
    return max(MIN_TOLERANCE_MS, TOLERANCE_SHARE * step_ms)


def classify(
    deviations: list[float], beat_positions: list[float], pocket: float, tol: float
) -> tuple[str, float, float, float]:
    """(class, mean_rel, spread, drift per beat) for a performed bar's confident words."""
    rel = np.asarray(deviations) - pocket
    mean_rel = float(rel.mean())
    spread = float(rel.std())
    positions = np.asarray(beat_positions)
    drift = float(np.polyfit(positions, rel, 1)[0]) if np.ptp(positions) > 0 else 0.0
    quarter = max(1, int(np.ceil(rel.size / 4)))
    last_quarter = float(rel[np.argsort(positions)][-quarter:].mean())
    if drift <= -tol and last_quarter <= -tol:
        return "rushed", mean_rel, spread, drift
    if drift >= tol and last_quarter >= tol:
        return "late", mean_rel, spread, drift
    size = abs(mean_rel)
    if size <= tol:
        label = "in_pocket"
    elif size <= 2 * tol:
        label = "slightly_ahead" if mean_rel < 0 else "slightly_behind"
    else:
        label = "rushed" if mean_rel < 0 else "late"
    return label, mean_rel, spread, drift


def pocket_label(pocket: float) -> str:
    if abs(pocket) <= ON_THE_BEAT_MS:
        return "on_the_beat"
    return "laid_back" if pocket > 0 else "pushing"
