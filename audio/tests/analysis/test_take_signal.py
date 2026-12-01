import json
from pathlib import Path

import numpy as np
import pytest
from fastapi.testclient import TestClient

from app.analysis.take.quality import MAX_EVENTS
from tests.analysis.take_helpers import signal
from tests.fixtures import synth

SR = synth.SR
ONSETS = [1.0, 1.25, 1.5, 1.9, 2.15, 2.4, 3.8, 4.05, 4.3, 4.7, 4.95, 5.2, 6.6, 6.85, 7.1]
BREATHS = (3.1, 5.8)


def _take(**kwargs: object) -> np.ndarray:
    return synth.synthetic_take(ONSETS, seconds=8.5, breaths_s=BREATHS, **kwargs)  # type: ignore[arg-type]


def _matches(found: list[float], planted: list[float], tolerance: float) -> int:
    return sum(any(abs(f - p) <= tolerance for f in found) for p in planted)


def test_vowel_onsets_breaths_and_activity(
    client: TestClient, headers: dict[str, str], storage_dir: Path, tmp_path: Path
) -> None:
    result = signal(client, headers, storage_dir, tmp_path, _take())
    onsets = [n["vowel_onset_ms"] / 1000 for n in result["nuclei"]]
    assert len(onsets) == len(ONSETS)
    assert max(min(abs(o - p) for o in onsets) for p in ONSETS) <= 0.010
    found = [(b["start_ms"] / 1000, b["end_ms"] / 1000) for b in result["breaths"]]
    hits = _matches([s for s, _ in found], list(BREATHS), 0.06)
    precision, recall = hits / max(len(found), 1), hits / len(BREATHS)
    assert 2 * precision * recall / max(precision + recall, 1e-9) >= 0.9
    assert result["quality"]["vocal_found"] is True
    assert len(result["activity"]) == 5
    assert result["quality"]["f0_median_hz"] == pytest.approx(144, abs=6)
    assert result["bleed"] is None
    assert result["bleed_skipped_reason"] == "no_beat"


def test_noise_floor_and_snr(
    client: TestClient, headers: dict[str, str], storage_dir: Path, tmp_path: Path
) -> None:
    take = synth.synthetic_take(ONSETS, seconds=8.5, noise_db=-55.0)
    quality = signal(client, headers, storage_dir, tmp_path, take)["quality"]
    assert quality["noise_floor_dbfs"] == pytest.approx(-55.0, abs=1.5)
    assert quality["snr_db"] == pytest.approx(
        quality["active_level_dbfs"] - quality["noise_floor_dbfs"], abs=0.01
    )
    assert quality["statuses"]["noise_floor"] == "check"
    names = {m["metric"] for m in quality["metrics"]}
    assert {"snr_db", "noise_floor_dbfs", "level_drift_lu"} <= names


def test_leading_digital_silence_leaves_noise_floor_and_activity_alone(
    client: TestClient, headers: dict[str, str], storage_dir: Path, tmp_path: Path
) -> None:
    lead_s = 1.5
    take = synth.synthetic_take(
        [onset + lead_s for onset in ONSETS], seconds=8.5 + lead_s, noise_db=-55.0
    )
    take[: round(lead_s * SR)] = 0.0
    result = signal(client, headers, storage_dir, tmp_path, take, label="lead-silence")
    assert result["quality"]["noise_floor_dbfs"] == pytest.approx(-55.0, abs=1.5)
    assert len(result["activity"]) == 5


def test_dense_take_keeps_its_quiet_syllables_active(
    client: TestClient, headers: dict[str, str], storage_dir: Path, tmp_path: Path
) -> None:
    onsets = [0.5 + 0.18 * i for i in range(61)]
    take = synth.synthetic_take(onsets, seconds=12.0)
    quiet_onset = onsets[30]
    quiet = slice(round((quiet_onset - 0.05) * SR), round((quiet_onset + 0.17) * SR))
    take[quiet] *= synth.db_to_amp(-30)
    result = signal(client, headers, storage_dir, tmp_path, take, label="dense")
    spans = [(a["start_ms"] / 1000, a["end_ms"] / 1000) for a in result["activity"]]
    assert any(start <= quiet_onset + 0.05 <= end for start, end in spans)


def test_clipping_runs_at_planted_times(
    client: TestClient, headers: dict[str, str], storage_dir: Path, tmp_path: Path
) -> None:
    take = _take()
    for at in (2.0, 4.5):
        start = round(at * SR)
        take[start : start + 5] = 1.0
    result = signal(client, headers, storage_dir, tmp_path, take, label="clip")
    clipping = result["quality"]["clipping"]
    assert [round(e["time_ms"]) for e in clipping["events"]] == [2000, 4500]
    assert clipping["status"] == "problem"
    assert result["quality"]["clipped_sample_ratio"] == pytest.approx(10 / take.size, rel=0.01)
    lossy = signal(client, headers, storage_dir, tmp_path, take, lossless=False, label="lossy")
    assert lossy["quality"]["clipping"]["status"] == "check"
    assert lossy["quality"]["clipping"]["note"]


def test_a_hard_clipped_stretch_is_one_event_and_many_bursts_are_capped(
    client: TestClient, headers: dict[str, str], storage_dir: Path, tmp_path: Path
) -> None:
    seconds = 30.0
    take = synth.synthetic_take(ONSETS, seconds=seconds)
    stretch = slice(round(2.0 * SR), round(4.0 * SR))
    take[stretch] = np.clip(4 * synth.tone(200, 2.0, 0.9), -1.0, 1.0)
    bursts = np.arange(8.0, 29.0, 0.08)
    for at in bursts:
        start = round(at * SR)
        take[start : start + 4] = 1.0
    clipping = signal(client, headers, storage_dir, tmp_path, take, label="dense-clip")["quality"][
        "clipping"
    ]
    assert clipping["count"] == 1 + bursts.size
    assert len(clipping["events"]) == MAX_EVENTS
    first = clipping["events"][0]
    assert (round(first["time_ms"]), first["duration_ms"]) == (2000, pytest.approx(2000, abs=5))


def test_hum_50hz_and_dc(
    client: TestClient, headers: dict[str, str], storage_dir: Path, tmp_path: Path
) -> None:
    take = _take()
    t = np.arange(take.size) / SR
    hum = sum(synth.db_to_amp(-50) / k * np.sin(2 * np.pi * 50 * k * t) for k in (1, 2, 3))
    take = (take + hum + 0.01).astype(np.float32)
    quality = signal(client, headers, storage_dir, tmp_path, take)["quality"]
    assert quality["hum"]["freq_hz"] == 50
    assert quality["hum"]["prominence_db"] > 20
    assert quality["hum"]["level_dbfs"] == pytest.approx(-51.8, abs=3)
    assert quality["dc_offset"] == pytest.approx(0.01, abs=0.001)
    assert quality["statuses"]["dc_offset"] == "check"


def test_no_hum_on_a_clean_take(
    client: TestClient, headers: dict[str, str], storage_dir: Path, tmp_path: Path
) -> None:
    quality = signal(client, headers, storage_dir, tmp_path, _take())["quality"]
    assert quality["hum"]["freq_hz"] is None
    assert quality["statuses"]["hum"] == "ok"


def test_plosive_and_sibilant_bursts_at_planted_times(
    client: TestClient, headers: dict[str, str], storage_dir: Path, tmp_path: Path
) -> None:
    take = _take()
    pops = (1.9, 4.7)
    for at in pops:
        n = round(0.03 * SR)
        pop = synth.lowpass(synth.white_noise(0.03, 1.0, seed=3), 100) * np.hanning(n)
        synth.place(take, 0.6 * pop / np.abs(pop).max(), at - 0.035)
    hisses = (2.6, 5.45)
    for at in hisses:
        hiss = synth.bandpass(synth.white_noise(0.08, 1.0, seed=4), 6000, 9000) * np.hanning(
            round(0.08 * SR)
        )
        synth.place(take, 0.2 * hiss / np.abs(hiss).max(), at)
    quality = signal(client, headers, storage_dir, tmp_path, take, label="burst")["quality"]
    plosive_times = [e["time_ms"] / 1000 for e in quality["plosives"]["events"]]
    assert _matches(plosive_times, list(pops), 0.06) == 2
    assert len(plosive_times) == 2
    sibilant_times = [e["time_ms"] / 1000 for e in quality["sibilance"]["events"]]
    assert _matches(sibilant_times, list(hisses), 0.05) == 2
    assert 6000 <= quality["sibilance"]["peak_hz"] <= 9000
    assert quality["sibilance"]["ratio_p95_db"] is not None


def test_band_limited_take_reports_its_bandwidth(
    client: TestClient, headers: dict[str, str], storage_dir: Path, tmp_path: Path
) -> None:
    take = _take(noise_db=-60.0)
    narrow = synth.lowpass(take, 8000)
    full = signal(client, headers, storage_dir, tmp_path, take, label="full")["quality"]
    limited = signal(client, headers, storage_dir, tmp_path, narrow, label="narrow")["quality"]
    assert limited["bandwidth_hz"] == pytest.approx(8000, abs=800)
    assert limited["statuses"]["bandwidth"] == "check"
    assert full["bandwidth_hz"] > 15000
    assert len(full["spectrum_third_octave_db"]) == 31
    assert full["spectrum_third_octave_db"][17] == 0


@pytest.mark.parametrize(("freq", "midi"), [(220.0, 57), (330.0, 64)])
def test_sung_tones_give_the_right_notes(
    client: TestClient,
    headers: dict[str, str],
    storage_dir: Path,
    tmp_path: Path,
    freq: float,
    midi: int,
) -> None:
    take = synth.silence(9.0)
    for start in (1.0, 4.0):
        synth.place(take, 0.3 * synth.vowel(freq, 2.0), start)
    pitch = signal(client, headers, storage_dir, tmp_path, take, label=f"tone{freq}")["pitch"]
    assert pitch["has_sung_parts"] is True
    expected_cents = 1200 * np.log2(freq / 440) + 6900 - 100 * midi
    assert {n["midi"] for n in pitch["notes"]} == {midi}
    assert all(abs(n["cents_off"] - expected_cents) <= 10 for n in pitch["notes"])


def test_vibrato_tone_reads_its_centre_note(
    client: TestClient, headers: dict[str, str], storage_dir: Path, tmp_path: Path
) -> None:
    take = synth.silence(7.0)
    synth.place(take, 0.3 * synth.vowel(261.63, 4.5, vibrato_cents=30), 1.0)
    key = {"pitch_class": 0, "mode": "major", "confidence": 0.9}
    beat, _ = synth.drum_pattern(100, 4, kicks=(0,), snares=(2,), hats_per_beat=1)
    result = signal(
        client, headers, storage_dir, tmp_path, take, beat=beat * 0.0, key=key, label="vib"
    )
    pitch = result["pitch"]
    assert pitch["has_sung_parts"] is True
    assert {n["midi"] for n in pitch["notes"]} == {60}
    assert all(abs(n["cents_off"]) <= 10 for n in pitch["notes"])
    assert pitch["in_key_pct"] == 100.0
    assert pitch["range"]["low_name"] == "C4"


def test_beat_bleed_and_its_offset(
    client: TestClient, headers: dict[str, str], storage_dir: Path, tmp_path: Path
) -> None:
    beat, _ = synth.drum_pattern(90, 8, kicks=(0, 2.5), snares=(1, 3), hats_per_beat=2)
    take = _take()
    offset_s = 1.2345
    start = round(offset_s * SR)
    bleed = beat[start : start + take.size]
    vocal_rms = np.sqrt(np.mean(take[np.abs(take) > 0.01] ** 2))
    gain = synth.db_to_amp(-25) * vocal_rms / np.sqrt(np.mean(bleed**2))
    mixed = (take + gain * bleed).astype(np.float32)
    result = signal(
        client, headers, storage_dir, tmp_path, mixed, beat=beat, offset_ms=1200.0, label="bleed"
    )
    bleed_out = result["bleed"]
    assert bleed_out["detected"] is True
    assert bleed_out["measured_offset_ms"] == pytest.approx(1234.5, abs=1.0)
    assert bleed_out["offset_difference_ms"] == pytest.approx(34.5, abs=1.0)
    assert bleed_out["level_db"] == pytest.approx(-25, abs=4)
    assert bleed_out["confidence"] >= 0.8
    clean = signal(client, headers, storage_dir, tmp_path, take, beat=beat, label="clean")
    assert clean["bleed"]["detected"] is False


def test_level_dip_is_reported(
    client: TestClient, headers: dict[str, str], storage_dir: Path, tmp_path: Path
) -> None:
    onsets = [1.0 + 0.25 * i for i in range(72)]
    take = synth.synthetic_take(onsets, seconds=20.0)
    dip = slice(round(8.0 * SR), round(14.0 * SR))
    take[dip] *= synth.db_to_amp(-9)
    quality = signal(client, headers, storage_dir, tmp_path, take, label="dip")["quality"]
    spans = quality["level_consistency"]["spans"]
    assert any(s["kind"] == "dip" and 7000 <= s["start_ms"] <= 10000 for s in spans)
    assert quality["level_consistency"]["drift_lu"] > 6


def test_take_without_a_beat_gets_an_estimated_tempo(
    client: TestClient, headers: dict[str, str], storage_dir: Path, tmp_path: Path
) -> None:
    eighth = 60.0 / 90 / 2
    onsets = [1.0 + eighth * i for i in range(64) if i % 8 != 7]
    take = synth.synthetic_take(onsets, seconds=24.0, syllable_s=0.12)
    tempo = signal(client, headers, storage_dir, tmp_path, take, label="tempo")["take_tempo"]
    assert tempo["source"] == "estimated_from_take"
    readings = [tempo["bpm"]] + [c["bpm"] for c in tempo["candidates"]]
    assert any(abs(r - 90) <= 1.5 for r in readings)
    assert any(abs(r - 180) <= 3 or abs(r - 45) <= 1 for r in readings)
    assert 0 <= tempo["confidence"] <= 1


def test_silence_reports_no_vocal(
    client: TestClient, headers: dict[str, str], storage_dir: Path, tmp_path: Path
) -> None:
    result = signal(client, headers, storage_dir, tmp_path, synth.white_noise(5.0, 1e-4))
    assert result["quality"]["vocal_found"] is False
    assert result["nuclei"] == []
    assert result["quality"]["notes"]


def test_data_file_holds_the_curves(
    client: TestClient, headers: dict[str, str], storage_dir: Path, tmp_path: Path
) -> None:
    result = signal(client, headers, storage_dir, tmp_path, _take())
    data = json.loads((storage_dir / result["data_file"]["key"]).read_text())
    frames = round(8.5 / 0.01)
    assert abs(len(data["intensity_db"]) - frames) <= 2
    assert abs(len(data["clarity_ratio_db"]) - frames) <= 2
    assert data["hop_ms"] == 10.0
