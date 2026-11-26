"""Rough sections: measure-level chroma and MFCC features, a path-enhanced self-similarity
matrix, Foote novelty for boundaries snapped to measures, and greedy grouping into letters."""

import itertools
from dataclasses import dataclass

import librosa
import numpy as np
from scipy.signal import find_peaks

KERNEL_MEASURES = 4
PATH_ENHANCE_WIDTH = 3
SNAP_MULTIPLE = 4
SNAP_DISTANCE = 1
MIN_SECTION_MEASURES = 2
MAX_SECTIONS = 40
GROUP_SIMILARITY = 0.6
NOVELTY_PROMINENCE = 0.1
LOW_ENERGY = 1 / 3
HIGH_ENERGY = 2 / 3
INTRO_MAX_MEASURES = 8
LETTERS = "ABCDEFGHIJKLMNOPQRSTUVWXYZ"


@dataclass(frozen=True)
class Section:
    start_measure: int
    end_measure: int
    group: str
    energy_level: str
    hint: str | None


def _standardise(features: np.ndarray) -> np.ndarray:
    spread = features.std(axis=1, keepdims=True)
    return (features - features.mean(axis=1, keepdims=True)) / np.where(spread > 0, spread, 1)


def _cosine(a: np.ndarray, b: np.ndarray) -> float:
    norm = np.linalg.norm(a) * np.linalg.norm(b)
    return float(a @ b / norm) if norm > 0 else 1.0


def _novelty(similarity: np.ndarray, half: int) -> np.ndarray:
    size = similarity.shape[0]
    sign = np.sign(np.arange(-half, half) + 0.5)
    kernel = np.outer(sign, sign)
    padded = np.pad(similarity, half, mode="edge")
    novelty = np.array(
        [float(np.sum(kernel * padded[i : i + 2 * half, i : i + 2 * half])) for i in range(size)]
    )
    novelty = np.maximum(novelty, 0)
    return novelty / novelty.max() if novelty.max() > 0 else novelty


def _snap(boundary: int, measures: int) -> int:
    nearest = int(round(boundary / SNAP_MULTIPLE) * SNAP_MULTIPLE)
    return (
        nearest if abs(nearest - boundary) <= SNAP_DISTANCE and 0 < nearest < measures else boundary
    )


def boundaries(features: np.ndarray) -> list[int]:
    measures = features.shape[1]
    if measures < 2 * MIN_SECTION_MEASURES:
        return [0, measures]
    unit = _standardise(features)
    unit = unit / np.maximum(np.linalg.norm(unit, axis=0, keepdims=True), 1e-9)
    similarity = unit.T @ unit
    enhanced = librosa.segment.path_enhance(similarity, PATH_ENHANCE_WIDTH)
    novelty = _novelty(enhanced, min(KERNEL_MEASURES, measures // 2))
    peaks, _ = find_peaks(novelty, prominence=NOVELTY_PROMINENCE)
    cuts = sorted({_snap(int(p), measures) for p in peaks if 0 < p < measures})
    edges = [0]
    for cut in cuts:
        if cut - edges[-1] >= MIN_SECTION_MEASURES and measures - cut >= MIN_SECTION_MEASURES:
            edges.append(cut)
    edges.append(measures)
    while len(edges) - 1 > MAX_SECTIONS:
        lengths = np.diff(edges)
        edges.pop(int(np.argmin(lengths[1:])) + 1)
    return edges


def _level(energy: float) -> str:
    if energy < LOW_ENERGY:
        return "low"
    return "high" if energy >= HIGH_ENERGY else "mid"


def build_sections(features: np.ndarray, measure_energy: np.ndarray) -> list[Section]:
    edges = boundaries(features)
    unit = _standardise(features) if features.shape[1] > 1 else features
    centroids: list[np.ndarray] = []
    groups: list[int] = []
    for start, end in itertools.pairwise(edges):
        mean = unit[:, start:end].mean(axis=1)
        scores = [_cosine(mean, c) for c in centroids]
        if scores and max(scores) >= GROUP_SIMILARITY:
            groups.append(int(np.argmax(scores)))
        elif len(centroids) < len(LETTERS):
            centroids.append(mean)
            groups.append(len(centroids) - 1)
        else:
            groups.append(int(np.argmax(scores)))
    energies = [float(measure_energy[s:e].mean()) for s, e in itertools.pairwise(edges)]
    hook_group = _hook_group(groups, energies)
    sections: list[Section] = []
    for index, (start, end) in enumerate(itertools.pairwise(edges)):
        level = _level(energies[index])
        hint: str | None = None
        if index == 0 and level == "low" and end - start <= INTRO_MAX_MEASURES and len(edges) > 2:
            hint = "intro"
        elif index == len(edges) - 2 and level == "low" and len(edges) > 2:
            hint = "outro"
        elif groups[index] == hook_group:
            hint = "possible_hook"
        sections.append(
            Section(
                start_measure=start + 1,
                end_measure=end,
                group=LETTERS[groups[index]],
                energy_level=level,
                hint=hint,
            )
        )
    return sections


def _hook_group(groups: list[int], energies: list[float]) -> int | None:
    repeated = {g for g in set(groups) if groups.count(g) >= 2}
    if len(set(groups)) < 2 or not repeated:
        return None
    mean_energy = {
        g: np.mean([e for gg, e in zip(groups, energies, strict=True) if gg == g]) for g in repeated
    }
    return max(mean_energy, key=lambda g: mean_energy[g])
