from pathlib import Path

import numpy as np
from fastapi.testclient import TestClient

from tests.analysis.beat_helpers import analyse
from tests.fixtures import synth

BPM = 100.0
MEASURE_S = 4 * 60.0 / BPM


def _part(kind: str, measures: int) -> np.ndarray:
    if kind == "intro":
        return (
            0.3
            * synth.chord_progression(9, "minor", measures=measures, bpm=BPM)[
                : round(measures * MEASURE_S * synth.SR)
            ]
        )
    drums, _ = synth.drum_pattern(
        BPM,
        measures,
        kicks=(0, 2.5) if kind == "verse" else (0, 1.5, 2.5, 3.5),
        snares=(1, 3),
        hats_per_beat=1 if kind == "verse" else 4,
    )
    drums = drums[: round(measures * MEASURE_S * synth.SR)]
    if kind == "hook":
        lead = synth.chord_progression(2, "major", measures=measures, bpm=BPM)[: drums.size]
        return 1.4 * drums + 0.8 * lead
    return 0.5 * drums


def _song(layout: list[tuple[str, int]]) -> np.ndarray:
    return np.concatenate([_part(kind, measures) for kind, measures in layout] + [synth.silence(1)])


def test_repeating_verse_and_hook_sections(
    client: TestClient, headers: dict[str, str], storage_dir: Path, tmp_path: Path
) -> None:
    layout = [("verse", 8), ("hook", 8), ("verse", 8), ("hook", 8)]
    result = analyse(client, headers, storage_dir, tmp_path, _song(layout), hints={"bpm": BPM})
    sections = result["sections"]
    assert [s["start_measure"] for s in sections] == [1, 9, 17, 25]
    groups = [s["group"] for s in sections]
    assert groups[0] == groups[2] != groups[1] == groups[3]
    assert [s["hint"] for s in sections][1::2] == ["possible_hook", "possible_hook"]
    assert all(s["end_measure"] - s["start_measure"] + 1 >= 2 for s in sections)
    energy = result["energy"]["per_measure"]
    assert np.mean(energy[8:16]) > np.mean(energy[0:8]) + 0.3
    assert sections[1]["energy_level"] == "high"


def test_quiet_intro_is_hinted(
    client: TestClient, headers: dict[str, str], storage_dir: Path, tmp_path: Path
) -> None:
    layout = [("intro", 4), ("hook", 8), ("verse", 8), ("hook", 8)]
    result = analyse(client, headers, storage_dir, tmp_path, _song(layout), hints={"bpm": BPM})
    first = result["sections"][0]
    assert first["hint"] == "intro"
    assert first["energy_level"] == "low"
    assert first["end_measure"] <= 8


def test_vocal_room_measures_the_1_to_4_khz_share(
    client: TestClient, headers: dict[str, str], storage_dir: Path, tmp_path: Path
) -> None:
    drums, _ = synth.drum_pattern(BPM, 8, kicks=(0, 2.5), snares=(1, 3), hats_per_beat=2)
    bright = drums + synth.bandpass(synth.white_noise(drums.size / synth.SR, 0.3), 1200, 3500)
    dull = analyse(client, headers, storage_dir, tmp_path, drums, label="dull")
    busy = analyse(client, headers, storage_dir, tmp_path, bright, label="busy")
    assert np.mean(busy["vocal_band_density"]) > np.mean(dull["vocal_band_density"]) + 0.2
    assert all(0 <= v <= 1 for v in busy["vocal_band_density"])
    assert 0 <= busy["energy"]["mean"] <= 1
