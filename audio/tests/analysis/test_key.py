from pathlib import Path

import pytest
from fastapi.testclient import TestClient

from tests.analysis.beat_helpers import analyse
from tests.fixtures import synth


@pytest.mark.parametrize(
    ("tonic", "mode", "camelot"),
    [(9, "minor", "8A"), (0, "major", "8B"), (6, "minor", "11A")],
)
def test_progressions_with_808_bass(
    client: TestClient,
    headers: dict[str, str],
    storage_dir: Path,
    tmp_path: Path,
    tonic: int,
    mode: str,
    camelot: str,
) -> None:
    drums, _ = synth.drum_pattern(90, 8, kicks=(0, 2.5), snares=(1, 3), hats_per_beat=2)
    harmony = synth.chord_progression(tonic, mode, measures=8, bpm=90)
    mix = harmony[: drums.size] + 0.5 * drums[: harmony.size]
    key = analyse(client, headers, storage_dir, tmp_path, mix)["key"]
    assert (key["pitch_class"], key["mode"]) == (tonic, mode)
    assert key["camelot"] == camelot


def test_relative_key_runner_up(
    client: TestClient, headers: dict[str, str], storage_dir: Path, tmp_path: Path
) -> None:
    harmony = synth.chord_progression(
        9, "minor", measures=8, bpm=90, progression=synth.RELATIVE_PROGRESSION
    )
    drums, _ = synth.drum_pattern(90, 8, kicks=(0, 2.5), snares=(1, 3), hats_per_beat=2)
    mix = harmony[: drums.size] + 0.5 * drums[: harmony.size]
    key = analyse(client, headers, storage_dir, tmp_path, mix)["key"]
    assert {key["name"], key["runner_up"]["name"]} == {"A minor", "C major"}
    assert key["confidence"] < 0.5
