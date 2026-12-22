import json
from pathlib import Path

import numpy as np
import pytest
from fastapi.testclient import TestClient

from tests.analysis.take_helpers import ANALYSIS_ID, signal
from tests.fixtures import synth
from tests.helpers import new_key, post

ROUTE = "/v1/analyze/take/delivery"
BPM = 90.0
BEAT_MS = 60_000 / BPM
SIXTEENTH_MS = BEAT_MS / 4
WORDS_PER_BAR = 8


def _grid(measures: int = 24, bpm: float = BPM) -> dict:
    beats = [i * 60_000 / bpm for i in range(measures * 4)]
    return {"beats_ms": beats, "downbeats_ms": beats[::4], "bpm": bpm, "source": "beat"}


def _data_file(storage_dir: Path, seconds: float = 120.0) -> str:
    key = new_key("analysis", "json")
    path = storage_dir / key
    path.parent.mkdir(parents=True, exist_ok=True)
    frames = int(seconds * 100)
    path.write_text(json.dumps({"hop_ms": 10.0, "clarity_ratio_db": [0.0] * frames}))
    return key


def _bar_times(
    measure: int,
    deviation_ms: float,
    *,
    triplet: bool = False,
    sixteenths: bool = False,
    drift_ms_per_beat: float = 0.0,
    beat_ms: float = BEAT_MS,
) -> list[float]:
    """Beat-time timing points of one performed bar starting at a measure."""
    start = measure * 4 * beat_ms
    step = beat_ms / 3 if triplet else beat_ms / 4 if sixteenths else beat_ms / 2
    return [
        start + i * step + deviation_ms + drift_ms_per_beat * (i * step / beat_ms)
        for i in range(WORDS_PER_BAR)
    ]


def _request(
    storage_dir: Path,
    bars: list[list[float]],
    *,
    offset_ms: float = 0.0,
    grid: dict | None = None,
    role: str = "main",
    confidence: float = 0.9,
    main_reference: list | None = None,
) -> dict:
    performed, nuclei = [], []
    for b, times in enumerate(bars):
        words = []
        for w, beat_time in enumerate(times):
            take_time = beat_time - offset_ms
            nuclei.append(
                {"peak_ms": take_time + 60, "vowel_onset_ms": take_time, "intensity_db": -20}
            )
            phones = [{"code": "AA", "expected_ipa": ["aː"], "heard_ipa": "aː", "confidence": 0.9}]
            words.append(
                {
                    "index": w,
                    "start_ms": take_time - 30,
                    "end_ms": take_time + 120,
                    "confidence": confidence,
                    "status": "aligned",
                    "phones": phones,
                }
            )
        performed.append(
            {
                "bar_ref": f"bar-{b}",
                "occurrence": 1,
                "start_ms": words[0]["start_ms"],
                "end_ms": words[-1]["end_ms"],
                "words": words,
            }
        )
    return {
        "analysis_id": ANALYSIS_ID,
        "duration_ms": 120_000,
        "signal_data_key": _data_file(storage_dir),
        "offset_ms": offset_ms,
        "role": role,
        "take_source": "recorded",
        "grid": grid if grid is not None else _grid(),
        "nuclei": nuclei,
        "activity": [{"start_ms": b["start_ms"], "end_ms": b["end_ms"]} for b in performed],
        "breaths": [],
        "alignment": {
            "method": "ctc",
            "mean_confidence": confidence,
            "performed_bars": performed,
            "unplaced": [],
        },
        "written_syllables": {f"bar-{b}": WORDS_PER_BAR for b in range(len(bars))},
        "main_reference": main_reference,
    }


def _deliver(client: TestClient, headers: dict[str, str], body: dict) -> dict:
    return post(client, ROUTE, body, headers)


def test_planted_bar_classes(
    client: TestClient, headers: dict[str, str], storage_dir: Path
) -> None:
    on_grid = [_bar_times(m, 0) for m in (0, 1, 2, 3, 4, 5)]
    planted = [
        *on_grid,
        _bar_times(6, 35),
        _bar_times(7, -40),
        _bar_times(8, 0, sixteenths=True, drift_ms_per_beat=-20),
        _bar_times(9, 0, triplet=True),
        _bar_times(10, 22),
    ]
    result = _deliver(client, headers, _request(storage_dir, planted))
    classes = [b["bar_class"] for b in result["bars"]]
    assert classes[:6] == ["in_pocket"] * 6
    assert classes[6] == "late"
    assert classes[7] == "rushed"
    assert classes[10] == "slightly_behind"
    assert classes[8] == "rushed"
    assert classes[9] == "in_pocket"
    assert result["bars"][9]["subdivision"] == "triplet"
    assert result["summary"]["pocket_ms"] == pytest.approx(0, abs=2)
    assert result["summary"]["tightness_ms"] == pytest.approx(0, abs=2)
    assert all(b["delivered"] == WORDS_PER_BAR for b in result["bars"])
    assert not any(b["syllable_flag"] for b in result["bars"])


def test_laid_back_take_is_in_its_own_pocket(
    client: TestClient, headers: dict[str, str], storage_dir: Path
) -> None:
    bars = [_bar_times(m, 25) for m in range(8)]
    result = _deliver(client, headers, _request(storage_dir, bars))
    summary = result["summary"]
    assert summary["pocket_ms"] == pytest.approx(25, abs=2)
    assert summary["pocket_label"] == "laid_back"
    assert summary["tightness_ms"] == pytest.approx(0, abs=2)
    assert summary["on_grid_pct"] == 100.0
    assert {b["bar_class"] for b in result["bars"]} == {"in_pocket"}
    assert summary["suggested_nudge_ms"] is None


@pytest.mark.parametrize(("latency_ms", "bpm"), [(80, 90.0), (120, 90.0), (80, 140.0)])
def test_constant_latency_suggests_a_nudge(
    client: TestClient, headers: dict[str, str], storage_dir: Path, latency_ms: float, bpm: float
) -> None:
    bars = [_bar_times(m, latency_ms, beat_ms=60_000 / bpm) for m in range(8)]
    body = _request(storage_dir, bars, grid=_grid(bpm=bpm))
    summary = _deliver(client, headers, body)["summary"]
    assert summary["suggested_nudge_ms"] == pytest.approx(-latency_ms, abs=2)
    assert summary["nudge_reason"] == "possible_latency_error"


def _opening_off_the_downbeat(measure: int, sixteenths: int, pocket_ms: float) -> list[float]:
    """A bar whose first word sits whole 16ths before (negative) or after the downbeat."""
    times = _bar_times(measure, pocket_ms)
    first = measure * 4 * BEAT_MS + sixteenths * SIXTEENTH_MS + pocket_ms
    return [first, *times[:-1]] if sixteenths < 0 else [first, *times[1:]]


@pytest.mark.parametrize("sixteenths", [-1, 1])
@pytest.mark.parametrize("pocket_ms", [0.0, 30.0])
def test_bars_opening_a_16th_off_the_downbeat_suggest_no_nudge(
    client: TestClient,
    headers: dict[str, str],
    storage_dir: Path,
    sixteenths: int,
    pocket_ms: float,
) -> None:
    bars = [_opening_off_the_downbeat(m, sixteenths, pocket_ms) for m in range(1, 9)]
    summary = _deliver(client, headers, _request(storage_dir, bars))["summary"]
    assert summary["pocket_ms"] == pytest.approx(pocket_ms, abs=1)
    assert summary["suggested_nudge_ms"] is None
    assert summary["nudge_reason"] is None


def test_word_timing_uses_the_vowel_onset(
    client: TestClient, headers: dict[str, str], storage_dir: Path
) -> None:
    result = _deliver(client, headers, _request(storage_dir, [_bar_times(0, 0)], offset_ms=1500))
    word = result["words"][1]
    assert word["timing_source"] == "vowel_onset"
    assert word["beat_time_ms"] == pytest.approx(2 * SIXTEENTH_MS, abs=0.2)
    assert word["timing_point_ms"] == pytest.approx(2 * SIXTEENTH_MS - 1500, abs=0.2)


def test_fast_flow_gives_each_word_its_own_vowel_onset(
    client: TestClient, headers: dict[str, str], storage_dir: Path
) -> None:
    thirty_second_ms = SIXTEENTH_MS / 2
    bar = [4 * BEAT_MS + i * thirty_second_ms for i in range(WORDS_PER_BAR)]
    words = _deliver(client, headers, _request(storage_dir, [bar]))["words"]
    points = [w["timing_point_ms"] for w in words]
    assert points == pytest.approx(bar, abs=0.2)
    assert {w["timing_source"] for w in words} == {"vowel_onset"}


def test_low_confidence_words_are_excluded_and_flagged(
    client: TestClient, headers: dict[str, str], storage_dir: Path
) -> None:
    body = _request(storage_dir, [_bar_times(m, 0) for m in range(3)], confidence=0.3)
    result = _deliver(client, headers, body)
    assert result["summary"]["pocket_ms"] is None
    assert {b["bar_class"] for b in result["bars"]} == {"unknown"}
    assert all("unclear_to_aligner" in w["clarity_flags"] for w in result["words"])
    assert result["pronunciation"]["available"] is False


def test_no_grid_skips_timing_but_counts_syllables(
    client: TestClient, headers: dict[str, str], storage_dir: Path
) -> None:
    body = _request(storage_dir, [_bar_times(m, 0) for m in range(2)])
    body["grid"] = None
    result = _deliver(client, headers, body)
    assert result["timing_skipped_reason"] == "no_beat"
    assert result["bars"][0]["delivered"] == WORDS_PER_BAR
    assert result["summary"]["pocket_ms"] is None


def test_fallback_reports_per_measure(
    client: TestClient, headers: dict[str, str], storage_dir: Path
) -> None:
    body = _request(storage_dir, [_bar_times(m, 10) for m in range(4)])
    body["alignment"] = None
    result = _deliver(client, headers, body)
    assert result["timing_unit"] == "measures"
    assert [b["ref"] for b in result["bars"]] == [
        "measure-1",
        "measure-2",
        "measure-3",
        "measure-4",
    ]
    assert result["summary"]["pocket_ms"] == pytest.approx(10, abs=2)


def test_a_rest_ends_a_run_without_a_detected_breath(
    client: TestClient, headers: dict[str, str], storage_dir: Path
) -> None:
    body = _request(storage_dir, [_bar_times(0, 0)])
    body["activity"] = [
        {"start_ms": 0, "end_ms": 9_000},
        {"start_ms": 9_400, "end_ms": 12_000},
        {"start_ms": 14_000, "end_ms": 20_000},
    ]
    plan = _deliver(client, headers, body)["breath_plan"]
    assert plan["breaths_per_minute"] == 0
    assert plan["longest_run_s"] == 12.0
    assert plan["longest_run_flagged"] is True


def test_double_sync_against_the_best_main(
    client: TestClient, headers: dict[str, str], storage_dir: Path
) -> None:
    main = [_bar_times(m, 0) for m in range(4)]
    reference = [
        {
            "bar_ref": f"bar-{b}",
            "occurrence": 1,
            "words": [
                {"index": w, "beat_time_ms": t, "confidence": 0.9} for w, t in enumerate(times)
            ],
        }
        for b, times in enumerate(main)
    ]
    double = [_bar_times(0, 10), _bar_times(1, 12), _bar_times(2, 40), _bar_times(3, 8)]
    body = _request(storage_dir, double, role="double", main_reference=reference)
    sync = _deliver(client, headers, body)["double_sync"]
    assert sync["available"] is True
    assert sync["median_abs_ms"] == pytest.approx(11, abs=1.5)
    assert sync["within_30ms_pct"] == 75.0
    assert sync["loose_bar_refs"] == ["bar-2"]
    without = _deliver(client, headers, _request(storage_dir, double, role="double"))
    assert without["double_sync"]["reason"] == "no_best_main"


def test_planted_muffled_word_is_flagged_and_clean_words_are_not(
    client: TestClient, headers: dict[str, str], storage_dir: Path, tmp_path: Path
) -> None:
    onsets = [1.0 + 0.3 * i for i in range(16)]
    take = synth.synthetic_take(onsets, seconds=7.0, syllable_s=0.2)
    muffled_index = 9
    start, end = (
        round((onsets[muffled_index] - 0.06) * synth.SR),
        round((onsets[muffled_index] + 0.22) * synth.SR),
    )
    take[start:end] = synth.lowpass(take[start:end], 1200) * synth.db_to_amp(-10)
    signalled = signal(client, headers, storage_dir, tmp_path, take, label="muffled")
    words = [
        {
            "index": i,
            "start_ms": t * 1000 - 30,
            "end_ms": t * 1000 + 200,
            "confidence": 0.9,
            "status": "aligned",
            "phones": [
                {
                    "code": "AA",
                    "expected_ipa": ["aː"],
                    "heard_ipa": "aː",
                    "confidence": 0.3 if i == muffled_index else 0.9,
                }
            ],
        }
        for i, t in enumerate(onsets)
    ]
    body = {
        "analysis_id": ANALYSIS_ID,
        "duration_ms": signalled["duration_ms"],
        "signal_data_key": signalled["data_file"]["key"],
        "offset_ms": 0.0,
        "role": "main",
        "take_source": "recorded",
        "grid": None,
        "nuclei": signalled["nuclei"],
        "activity": signalled["activity"],
        "breaths": signalled["breaths"],
        "alignment": {
            "method": "ctc",
            "mean_confidence": 0.9,
            "unplaced": [],
            "performed_bars": [
                {
                    "bar_ref": "bar-0",
                    "occurrence": 1,
                    "start_ms": 970,
                    "end_ms": 5700,
                    "words": words,
                }
            ],
        },
    }
    result = _deliver(client, headers, body)
    flagged = [w["index"] for w in result["words"] if "muffled" in w["clarity_flags"]]
    assert flagged == [muffled_index]
    assert result["pronunciation"]["available"] is True
    verdicts = {w["index"]: w["pronunciation"]["flag"] for w in result["words"]}
    assert [i for i, flag in verdicts.items() if flag] == [muffled_index]
    assert np.isfinite(result["words"][0]["clarity_ratio_db"])
