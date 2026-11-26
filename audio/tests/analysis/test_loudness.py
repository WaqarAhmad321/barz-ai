import re
import subprocess
from pathlib import Path

import numpy as np
import pyloudnorm
import pytest
import soundfile as sf
from scipy import signal

from app.analysis.measure import frame_rms
from app.core import loudness
from app.core.blockwise import BLOCK_SAMPLES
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


def _long_stereo() -> np.ndarray:
    """Longer than two processing blocks, with a quiet stretch so both gates act."""
    rng = np.random.default_rng(11)
    frames = 2 * BLOCK_SAMPLES + 12_345
    noise = rng.standard_normal((frames, 2)) * 0.1
    noise[frames // 3 : frames // 2] *= 0.001
    return noise.astype(np.float32)


def test_integrated_loudness_matches_pyloudnorm_exactly_across_blocks() -> None:
    stereo = _long_stereo()
    for samples in (stereo, np.ascontiguousarray(stereo[:, 0])):
        expected = pyloudnorm.Meter(SR).integrated_loudness(samples)
        assert loudness.integrated_lufs(samples, SR) == expected


def test_block_wise_power_and_windows_equal_one_pass_over_the_signal() -> None:
    stereo = _long_stereo()
    meter = pyloudnorm.Meter(SR)
    one_pass = np.zeros(stereo.shape[0])
    for channel in range(2):
        weighted = stereo[:, channel].astype(np.float64)
        for stage in meter._filters.values():
            weighted = signal.lfilter(stage.b, stage.a, weighted)
        one_pass += weighted * weighted
    power = loudness.k_weighted_power(stereo, SR)
    assert np.array_equal(power, one_pass)
    window, hop = 3 * SR, SR // 10
    cumulative = np.concatenate([[0.0], np.cumsum(one_pass)])
    ends = np.arange(window, one_pass.size + 1, hop)
    expected = loudness.power_to_lufs((cumulative[ends] - cumulative[ends - window]) / window)
    assert np.array_equal(loudness.windowed_lufs(power, SR, 3.0), expected)
    assert np.array_equal(loudness.windowed_k_weighted_lufs(stereo, SR, 3.0), expected)


def test_block_wise_frame_rms_equals_one_pass() -> None:
    mono = _long_stereo()[:, 0]
    squared = np.concatenate([[0.0], np.cumsum(mono.astype(np.float64) ** 2)])
    for frame, hop in ((480, None), (320, 160)):
        starts = np.arange(0, mono.size - frame + 1, hop or frame)
        expected = np.sqrt((squared[starts + frame] - squared[starts]) / frame)
        assert np.array_equal(frame_rms(mono, frame, hop), expected)
