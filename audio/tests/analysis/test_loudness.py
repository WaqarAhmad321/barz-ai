import re
import subprocess
from pathlib import Path

import numpy as np
import pytest
import soundfile as sf

from app.core import loudness
from tests.fixtures import synth

SR = 48_000


def _ebur128(path: Path) -> dict[str, float]:
    report = subprocess.run(
        [
            "ffmpeg",
            "-nostdin",
            "-hide_banner",
            "-i",
            str(path),
            "-af",
            "ebur128=peak=true",
            "-f",
            "null",
            "-",
        ],
        capture_output=True,
        check=True,
        text=True,
    ).stderr
    summary = report[report.rindex("Summary:") :]

    def value(label: str) -> float:
        match = re.search(rf"{label}:\s+(-?[\d.]+)", summary)
        assert match, label
        return float(match.group(1))

    return {"integrated": value("I"), "lra": value("LRA"), "true_peak": value("Peak")}


def _gain_to(samples: np.ndarray, target_lufs: float) -> np.ndarray:
    measured = loudness.integrated_lufs(samples, SR)
    assert measured is not None
    return (samples * 10 ** ((target_lufs - measured) / 20)).astype(np.float32)


def test_997_hz_sine_reads_its_theoretical_loudness() -> None:
    amplitude = 10 ** ((-23 + 3.01) / 20)
    sine = synth.tone(997, 10.0, amplitude)
    assert loudness.integrated_lufs(sine, SR) == pytest.approx(-23.0, abs=0.1)


def test_pink_noise_at_minus_23_lufs_matches_ffmpeg(tmp_path: Path) -> None:
    pink = _gain_to(synth.pink_noise(20.0) * 0.5, -23.0)
    stereo = np.stack([pink, pink], axis=1)
    path = tmp_path / "pink.wav"
    sf.write(path, stereo, SR, subtype="FLOAT")
    oracle = _ebur128(path)
    assert loudness.integrated_lufs(stereo, SR) == pytest.approx(oracle["integrated"], abs=0.1)


def test_true_peak_exceeds_sample_peak_for_inter_sample_peaks(tmp_path: Path) -> None:
    t = np.arange(SR * 5) / SR
    quarter_rate = (0.9 * np.sin(2 * np.pi * (SR / 4) * t + np.pi / 4)).astype(np.float32)
    sample_peak = loudness.sample_peak_dbfs(quarter_rate)
    true_peak = loudness.true_peak_dbtp(quarter_rate)
    assert true_peak > sample_peak + 2.5
    assert true_peak == pytest.approx(20 * np.log10(0.9), abs=0.3)


def test_lra_and_true_peak_match_ffmpeg(tmp_path: Path) -> None:
    quiet = _gain_to(synth.pink_noise(15.0, seed=1), -30.0)
    loud = _gain_to(synth.pink_noise(15.0, seed=2), -18.0)
    burst = np.zeros(SR // 2, dtype=np.float32)
    burst[::97] = 0.95
    signal = np.concatenate([quiet, loud, burst, quiet])
    stereo = np.stack([signal, signal], axis=1)
    path = tmp_path / "dyn.wav"
    sf.write(path, stereo, SR, subtype="FLOAT")
    oracle = _ebur128(path)
    power = loudness.k_weighted_power(stereo, SR)
    short_term = loudness.windowed_lufs(power, SR, loudness.SHORT_TERM_WINDOW_S)
    lra = loudness.loudness_range_lu(short_term)
    assert lra is not None
    assert lra == pytest.approx(oracle["lra"], abs=0.5)
    assert loudness.true_peak_dbtp(stereo) == pytest.approx(oracle["true_peak"], abs=0.3)


def test_silence_has_no_integrated_loudness() -> None:
    assert loudness.integrated_lufs(np.zeros(SR * 3, dtype=np.float32), SR) is None
