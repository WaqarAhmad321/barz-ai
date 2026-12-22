from pathlib import Path

import numpy as np
import pytest
from fastapi.testclient import TestClient

from tests.analysis.beat_helpers import analyse
from tests.fixtures import synth


def _nearest_error_ms(beats_ms: list[float], truth_s: list[float]) -> float:
    truth = np.array(truth_s) * 1000
    inner = [b for b in beats_ms if truth[0] - 5 <= b <= truth[-1] + 5]
    return max(float(np.min(np.abs(truth - b))) for b in inner)


def _candidate_bpms(result: dict) -> list[float]:
    return [c["bpm"] for c in result["tempo"]["candidates"]]


def _has_candidate(result: dict, bpm: float) -> bool:
    return any(abs(c - bpm) <= bpm * 0.03 for c in _candidate_bpms(result))


@pytest.mark.parametrize("bpm", [60.0, 90.0, 95.5, 140.0, 170.0])
def test_click_tracks(
    client: TestClient,
    headers: dict[str, str],
    storage_dir: Path,
    tmp_path: Path,
    bpm: float,
) -> None:
    audio, truth = synth.click_track(bpm, 30.0)
    result = analyse(client, headers, storage_dir, tmp_path, audio)
    assert abs(result["tempo"]["bpm"] - bpm) <= 0.1
    assert result["grid"]["constant_tempo"] is True
    assert _nearest_error_ms(result["grid"]["beats_ms"], truth) <= 2.0
    assert result["tempo"]["confidence"] >= 0.6
    assert len(result["tempo"]["candidates"]) <= 5
    assert _has_candidate(result, bpm / 2) or bpm / 2 < 40
    assert _has_candidate(result, bpm * 2) or bpm * 2 > 240


def test_half_time_trap_140(
    client: TestClient, headers: dict[str, str], storage_dir: Path, tmp_path: Path
) -> None:
    trap, _ = synth.drum_pattern(140, 16, kicks=(0,), snares=(2,), hats_per_beat=4)
    result = analyse(client, headers, storage_dir, tmp_path, trap)
    assert abs(result["tempo"]["bpm"] - 140) <= 0.5
    assert _has_candidate(result, 70)


def test_lofi_70_keeps_140_as_a_candidate_with_lowered_confidence(
    client: TestClient, headers: dict[str, str], storage_dir: Path, tmp_path: Path
) -> None:
    lofi, _ = synth.drum_pattern(70, 10, kicks=(0, 2.5), snares=(1, 3), hats_per_beat=2)
    result = analyse(client, headers, storage_dir, tmp_path, lofi)
    assert abs(result["tempo"]["bpm"] - 70) <= 0.5
    assert _has_candidate(result, 140)
    assert result["tempo"]["confidence"] < 0.5


def test_boom_bap_90(
    client: TestClient, headers: dict[str, str], storage_dir: Path, tmp_path: Path
) -> None:
    beat, _ = synth.drum_pattern(90, 12, kicks=(0, 2.5), snares=(1, 3), hats_per_beat=2)
    result = analyse(client, headers, storage_dir, tmp_path, beat)
    assert abs(result["tempo"]["bpm"] - 90) <= 0.5


def _driving_eighths_beat(measures: int) -> np.ndarray:
    """100 BPM with every eighth hit nearly as hard as the beat: the strongest pulse is 200."""
    beat_s = 0.6
    out = synth.silence(measures * 4 * beat_s + 1.0)
    kick, snare, hat = synth.kick(), synth.snare(), synth.hat()
    for eighth in range(measures * 8):
        at = eighth * beat_s / 2
        synth.place(out, 0.8 * hat, at)
        synth.place(out, 0.5 * kick, at)
        if eighth % 8 == 0:
            synth.place(out, 0.4 * kick, at)
        if eighth % 4 == 2:
            synth.place(out, 0.35 * snare, at)
    return out


def test_beat_driven_by_eighths_reads_100_not_200(
    client: TestClient, headers: dict[str, str], storage_dir: Path, tmp_path: Path
) -> None:
    beat = _driving_eighths_beat(16)
    result = analyse(client, headers, storage_dir, tmp_path, beat)
    assert abs(result["tempo"]["bpm"] - 100) <= 0.5
    assert _has_candidate(result, 200)
    grid = result["grid"]
    assert abs(grid["beat_period_ms"] - 600) <= 1
    assert 16 <= grid["measure_count"] <= 17
    assert np.allclose(np.diff(grid["downbeats_ms"]), 2400, atol=3)
    corrected = analyse(client, headers, storage_dir, tmp_path, beat, hints={"bpm": 200})
    assert corrected["tempo"]["bpm"] == 200
    assert abs(corrected["grid"]["beat_period_ms"] - 300) < 0.01


def test_beat_without_offbeat_hats_reads_100_not_50(
    client: TestClient, headers: dict[str, str], storage_dir: Path, tmp_path: Path
) -> None:
    beat, _ = synth.drum_pattern(100, 16, kicks=(0, 2.5), snares=(1, 3), hats_per_beat=1)
    result = analyse(client, headers, storage_dir, tmp_path, beat)
    assert abs(result["tempo"]["bpm"] - 100) <= 0.5


def test_confirmed_bpm_hint_wins(
    client: TestClient, headers: dict[str, str], storage_dir: Path, tmp_path: Path
) -> None:
    trap, _ = synth.drum_pattern(140, 16, kicks=(0,), snares=(2,), hats_per_beat=4)
    result = analyse(client, headers, storage_dir, tmp_path, trap, hints={"bpm": 70})
    assert result["tempo"]["bpm"] == 70
    assert result["tempo"]["source"] == "hint"
    assert abs(result["grid"]["beat_period_ms"] - 60000 / 70) < 0.01


def test_one_beat_pickup_gets_the_right_downbeat(
    client: TestClient, headers: dict[str, str], storage_dir: Path, tmp_path: Path
) -> None:
    beat, downbeats = synth.drum_pattern(
        100, 12, kicks=(0,), snares=(1, 3), hats_per_beat=2, start_s=0.5, pickup_beats=1
    )
    result = analyse(client, headers, storage_dir, tmp_path, beat)
    grid = result["grid"]
    assert abs(grid["downbeats_ms"][0] - downbeats[0] * 1000) <= 2.0
    assert grid["pickup_beats"] == 1
    assert grid["downbeat_confidence"] > 0.3
    assert grid["measure_count"] == 12


def test_downbeat_shift_moves_the_one(
    client: TestClient, headers: dict[str, str], storage_dir: Path, tmp_path: Path
) -> None:
    beat, downbeats = synth.drum_pattern(100, 12, kicks=(0,), snares=(1, 3), hats_per_beat=2)
    shifted = analyse(client, headers, storage_dir, tmp_path, beat, hints={"downbeat_shift": 2})
    beat_ms = 600.0
    assert abs(shifted["grid"]["downbeats_ms"][0] - (downbeats[0] * 1000 + 2 * beat_ms)) <= 2.0
    assert shifted["grid"]["downbeat_shift"] == 2


def test_drifting_live_click_keeps_beats_within_15_ms(
    client: TestClient, headers: dict[str, str], storage_dir: Path, tmp_path: Path
) -> None:
    audio, truth = synth.click_track(100, 40.0, tempo_wobble=0.03)
    result = analyse(client, headers, storage_dir, tmp_path, audio)
    assert result["grid"]["constant_tempo"] is False
    assert result["grid"]["drift_ms"] > 10
    assert _nearest_error_ms(result["grid"]["beats_ms"], truth) <= 15.0
