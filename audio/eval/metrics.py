"""Pure scoring for the real-take evaluation (spec 9): onset errors, breath F1, BPM Acc1/Acc2
and key accuracy, plus Audacity label-track parsing."""

from dataclasses import dataclass
from pathlib import Path

import numpy as np

ACC_TOLERANCE = 0.04
ACC2_FACTORS = (1.0, 2.0, 0.5, 3.0, 1 / 3)
BREATH_MATCH_S = 0.15
ONSET_WITHIN_S = 0.050


@dataclass(frozen=True)
class Label:
    start_s: float
    end_s: float
    text: str


def read_labels(path: Path) -> list[Label]:
    """Audacity label track: start<TAB>end<TAB>text per line."""
    labels = []
    for line in path.read_text().splitlines():
        parts = line.split("\t")
        if len(parts) >= 3 and parts[0].strip():
            labels.append(Label(float(parts[0]), float(parts[1]), parts[2].strip()))
    return labels


def onset_errors(predicted_s: dict[str, float], truth_s: dict[str, float]) -> np.ndarray:
    shared = sorted(set(predicted_s) & set(truth_s))
    return np.array([abs(predicted_s[k] - truth_s[k]) for k in shared])


def onset_summary(errors: np.ndarray) -> dict[str, float | None]:
    if errors.size == 0:
        return {"median_ms": None, "within_50ms_pct": None, "count": 0}
    return {
        "median_ms": round(float(np.median(errors)) * 1000, 1),
        "within_50ms_pct": round(100 * float(np.mean(errors <= ONSET_WITHIN_S)), 1),
        "count": int(errors.size),
    }


def event_f1(predicted: list[tuple[float, float]], truth: list[tuple[float, float]]) -> float:
    """Greedy one-to-one matching of event starts within 150 ms."""
    if not predicted and not truth:
        return 1.0
    used: set[int] = set()
    hits = 0
    for start, _ in truth:
        candidates = [
            (abs(p[0] - start), i)
            for i, p in enumerate(predicted)
            if i not in used and abs(p[0] - start) <= BREATH_MATCH_S
        ]
        if candidates:
            used.add(min(candidates)[1])
            hits += 1
    precision = hits / len(predicted) if predicted else 0.0
    recall = hits / len(truth) if truth else 0.0
    return 0.0 if precision + recall == 0 else 2 * precision * recall / (precision + recall)


def bpm_accuracy(predicted: float, truth: float) -> tuple[bool, bool]:
    acc1 = abs(predicted - truth) <= ACC_TOLERANCE * truth
    acc2 = any(abs(predicted - truth * f) <= ACC_TOLERANCE * truth * f for f in ACC2_FACTORS)
    return acc1, acc2


def key_match(predicted: tuple[int, str], truth: tuple[int, str]) -> str:
    """exact, relative (same notes) or wrong."""
    if predicted == truth:
        return "exact"
    (pc, mode), (tpc, tmode) = predicted, truth
    relative_shift = 9 if tmode == "major" else 3
    if mode != tmode and pc == (tpc + relative_shift) % 12:
        return "relative"
    return "wrong"
