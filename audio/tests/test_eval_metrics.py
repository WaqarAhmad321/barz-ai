from pathlib import Path

import numpy as np
import pytest

from eval.metrics import bpm_accuracy, event_f1, key_match, onset_summary, read_labels


def test_audacity_labels(tmp_path: Path) -> None:
    path = tmp_path / "labels.txt"
    path.write_text("1.000000\t1.000000\tw:0:1\n2.5\t2.9\tbreath\n\n")
    labels = read_labels(path)
    assert [(lab.start_s, lab.text) for lab in labels] == [(1.0, "w:0:1"), (2.5, "breath")]


def test_bpm_accuracy_counts_octave_readings() -> None:
    assert bpm_accuracy(140.0, 140.0) == (True, True)
    assert bpm_accuracy(70.0, 140.0) == (False, True)
    assert bpm_accuracy(120.0, 140.0) == (False, False)


@pytest.mark.parametrize(
    ("predicted", "truth", "verdict"),
    [
        ((9, "minor"), (9, "minor"), "exact"),
        ((0, "major"), (9, "minor"), "relative"),
        ((9, "minor"), (0, "major"), "relative"),
        ((9, "major"), (9, "minor"), "wrong"),
    ],
)
def test_key_match(predicted: tuple[int, str], truth: tuple[int, str], verdict: str) -> None:
    assert key_match(predicted, truth) == verdict


def test_breath_f1_and_onsets() -> None:
    assert event_f1([(1.0, 1.3), (5.0, 5.2)], [(1.05, 1.3), (3.0, 3.3)]) == pytest.approx(0.5)
    summary = onset_summary(np.array([0.01, 0.02, 0.08]))
    assert summary == {"median_ms": 20.0, "within_50ms_pct": 66.7, "count": 3}
