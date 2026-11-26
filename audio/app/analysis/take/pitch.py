"""Pitch: f0 statistics over all voiced frames, and notes of sustained sung parts (a fast
YIN pass finds runs of at least 150 ms within +-50 cents; pyin refines them)."""

from dataclasses import dataclass

import librosa
import numpy as np

from app.analysis.take.frames import (
    F0_MAX_HZ,
    F0_MIN_HZ,
    FRAME_S,
    HOP,
    RATE,
    YIN_WINDOW,
    FrameFeatures,
)

STABLE_CENTS = 50.0
MIN_NOTE_S = 0.15
PYIN_PADDING_S = 0.2
SUNG_TOTAL_S = 4.0
SUNG_VOICED_SHARE = 0.10
KEY_CONFIDENCE_FOR_SCALE = 0.5
MAJOR_SCALE = (0, 2, 4, 5, 7, 9, 11)
MINOR_SCALE = (0, 2, 3, 5, 7, 8, 10)
NOTE_NAMES = ("C", "C#", "D", "Eb", "E", "F", "F#", "G", "Ab", "A", "Bb", "B")


@dataclass(frozen=True)
class Note:
    start_s: float
    end_s: float
    midi: int
    cents_off: float
    spread_cents: float


@dataclass(frozen=True)
class PitchResult:
    f0_median_hz: float | None
    f0_p10_hz: float | None
    has_sung_parts: bool
    sung_s: float
    notes: list[Note]
    contour: list[tuple[float, float]]


def note_name(midi: int) -> str:
    return f"{NOTE_NAMES[midi % 12]}{midi // 12 - 1}"


def _cents(f0: np.ndarray) -> np.ndarray:
    return 1200 * np.log2(np.maximum(f0, 1e-6) / 440.0) + 6900


def stable_runs(cents: np.ndarray, usable: np.ndarray, min_frames: int) -> list[tuple[int, int]]:
    runs: list[tuple[int, int]] = []
    start = 0
    while start < cents.size:
        if not usable[start]:
            start += 1
            continue
        end = start + 1
        while end < cents.size and usable[end]:
            if abs(cents[end] - np.median(cents[start : end + 1])) > STABLE_CENTS:
                break
            end += 1
        if end - start >= min_frames:
            runs.append((start, end))
            start = end
        else:
            start += 1
    return runs


def _merge_padded(runs: list[tuple[int, int]], pad: int, limit: int) -> list[tuple[int, int]]:
    merged: list[tuple[int, int]] = []
    for start, end in runs:
        lo, hi = max(0, start - pad), min(limit, end + pad)
        if merged and lo <= merged[-1][1]:
            merged[-1] = (merged[-1][0], max(hi, merged[-1][1]))
        else:
            merged.append((lo, hi))
    return merged


def analyse_pitch(y16: np.ndarray, frames: FrameFeatures) -> PitchResult:
    voiced_f0 = frames.f0_hz[frames.voiced]
    f0_median = float(np.median(voiced_f0)) if voiced_f0.size else None
    f0_p10 = float(np.percentile(voiced_f0, 10)) if voiced_f0.size else None
    min_frames = round(MIN_NOTE_S / FRAME_S)
    runs = stable_runs(_cents(frames.f0_hz), frames.voiced, min_frames)
    sung_s = sum(end - start for start, end in runs) * FRAME_S
    voiced_s = float(frames.voiced.sum()) * FRAME_S
    has_sung = sung_s >= SUNG_TOTAL_S or (voiced_s > 0 and sung_s / voiced_s >= SUNG_VOICED_SHARE)
    notes: list[Note] = []
    contour: list[tuple[float, float]] = []
    for lo, hi in _merge_padded(runs, round(PYIN_PADDING_S / FRAME_S), frames.f0_hz.size):
        segment = y16[lo * HOP : hi * HOP]
        if segment.size < YIN_WINDOW:
            continue
        f0, voiced, _ = librosa.pyin(
            segment,
            fmin=F0_MIN_HZ,
            fmax=F0_MAX_HZ,
            sr=RATE,
            frame_length=YIN_WINDOW,
            hop_length=HOP,
        )
        voiced = voiced & np.isfinite(f0)
        cents = _cents(np.nan_to_num(f0, nan=1.0))
        for start, end in stable_runs(cents, voiced, min_frames):
            median = float(np.median(cents[start:end]))
            midi = round(median / 100)
            notes.append(
                Note(
                    start_s=(lo + start) * FRAME_S,
                    end_s=(lo + end) * FRAME_S,
                    midi=midi,
                    cents_off=round(median - 100 * midi, 1),
                    spread_cents=float(np.median(np.abs(cents[start:end] - median))),
                )
            )
        contour.extend(((lo + i) * FRAME_S, float(f0[i])) for i in range(f0.size) if voiced[i])
    return PitchResult(f0_median, f0_p10, has_sung, sung_s, notes, contour)


def in_key_pct(notes: list[Note], key: tuple[int, str, float] | None) -> float | None:
    if key is None or not notes or key[2] < KEY_CONFIDENCE_FOR_SCALE:
        return None
    tonic, mode, _ = key
    scale = {(tonic + step) % 12 for step in (MAJOR_SCALE if mode == "major" else MINOR_SCALE)}
    total = sum(n.end_s - n.start_s for n in notes)
    inside = sum(n.end_s - n.start_s for n in notes if n.midi % 12 in scale)
    return round(100 * inside / total, 1) if total > 0 else None
