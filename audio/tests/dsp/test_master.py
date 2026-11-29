import numpy as np
import pytest

from app.dsp.audio_io import resample
from app.dsp.chain import render_chain
from app.dsp.errors import DspError
from app.dsp.master import (
    MAX_SEARCH_PASSES,
    PEAK_REDUCTION_BOUND_DB,
    clip_peaks,
    limit,
    master,
    search_gain,
    tone_and_dynamics,
)
from app.dsp.meters import integrated_lufs, true_peak_dbtp
from app.dsp.mix import MixInputs, render_mix
from app.dsp.range import full_window
from app.dsp.resolve import master_plan, resolve_track
from tests.dsp.mixing import mix_plan, track
from tests.dsp.signals import SR, synthetic_beat, synthetic_vocal

OUTPUT_RATE = 44100


def _pipeline_song(bass: bool, vocal_over_beat_lu: float, beat_limiting_db: float) -> np.ndarray:
    """The real pipeline: a Trap-chain stem mixed over a beat delivered loud, at 44.1 kHz."""
    raw_beat = synthetic_beat(30.0, bpm=90.0)
    if bass:
        t = np.arange(raw_beat.shape[-1]) / SR
        sub = 0.4 * np.sin(2 * np.pi * 55 * t) * (0.7 + 0.3 * np.sin(2 * np.pi * 1.5 * t))
        raw_beat = raw_beat + np.vstack([sub, sub])
    beat_gain = beat_limiting_db - (true_peak_dbtp(raw_beat) or 0.0)
    beat = limit(raw_beat, beat_gain, -1.0, SR, true_peak=False)
    take = synthetic_vocal(30.0, seed=12, lead_silence_s=0.3, pops=False).audio
    stem = render_chain(take, resolve_track("trap", "main").chain, full_window(take.size)).audio
    plan = mix_plan([track(level_offset_lu=vocal_over_beat_lu)])
    mixed = render_mix(plan, MixInputs({"main1": stem}, beat))
    return resample(mixed.audio, SR, OUTPUT_RATE)


@pytest.fixture(scope="module")
def vocal_forward_song() -> np.ndarray:
    return _pipeline_song(bass=False, vocal_over_beat_lu=1.0, beat_limiting_db=10.0)


@pytest.fixture(scope="module")
def dense_song() -> np.ndarray:
    """Beat-led, 808-heavy material of the kind Loud and Club masters are made from."""
    return _pipeline_song(bass=True, vocal_over_beat_lu=-6.0, beat_limiting_db=10.0)


def _check_target(song: np.ndarray, target: str) -> None:
    plan = master_plan(target)  # type: ignore[arg-type]
    rendered = master(song, plan, OUTPUT_RATE)
    loudness = integrated_lufs(rendered.audio, OUTPUT_RATE)
    assert loudness == pytest.approx(plan.target_lufs, abs=0.5)
    assert true_peak_dbtp(rendered.audio) <= plan.ceiling_dbtp
    assert rendered.result.target_reached
    assert rendered.result.passes <= MAX_SEARCH_PASSES + 3
    assert rendered.result.achieved_lufs == pytest.approx(loudness, abs=0.01)


@pytest.mark.parametrize("target", ["streaming", "apple"])
def test_true_peak_under_ceiling(vocal_forward_song: np.ndarray, target: str) -> None:
    _check_target(vocal_forward_song, target)


@pytest.mark.parametrize("target", ["loud", "club"])
def test_loud_targets_reach_loudness_under_minus_2_dbtp(
    dense_song: np.ndarray, target: str
) -> None:
    _check_target(dense_song, target)


def test_loud_targets_use_minus_2_dbtp_and_the_clipper(dense_song: np.ndarray) -> None:
    rendered = master(dense_song, master_plan("club"), OUTPUT_RATE)
    assert master_plan("club").ceiling_dbtp == -2.0
    assert rendered.result.clipper_db > 0
    assert 0 < rendered.result.clipper_db <= 2.0 + 1e-6


def test_unreachable_target_is_reported_with_finite_numbers() -> None:
    clicks = np.zeros((2, OUTPUT_RATE * 20))
    clicks[:, ::OUTPUT_RATE] = 0.9
    clicks += np.random.default_rng(3).standard_normal(clicks.shape) * 1e-3
    plan = master_plan("custom").model_copy(
        update={"target_lufs": -7.0, "ceiling_dbtp": -1.0, "clipper": "off"}
    )
    rendered = master(clicks, plan, OUTPUT_RATE)
    result = rendered.result
    assert result.target_reached is False
    assert result.achieved_lufs is not None
    assert np.isfinite(result.achieved_lufs)
    assert result.achieved_lufs < -7.5
    assert result.limiter_peak_reduction_db == pytest.approx(8.0, abs=0.6)
    assert np.all(np.isfinite(rendered.audio))
    assert true_peak_dbtp(rendered.audio) <= -1.0


def test_silent_mix_fails_clearly() -> None:
    with pytest.raises(DspError) as raised:
        master(np.zeros((2, OUTPUT_RATE * 5)), master_plan(), OUTPUT_RATE)
    assert raised.value.code == "silent_input"
    assert "silent" in raised.value.detail


def test_mono_bass_and_width() -> None:
    rng = np.random.default_rng(8)
    left = rng.standard_normal(OUTPUT_RATE * 10) * 0.05
    right = rng.standard_normal(OUTPUT_RATE * 10) * 0.05
    stereo = np.vstack([left, right])
    narrow = master_plan().model_copy(update={"width": -100.0, "glue": 0.0})
    rendered = master(stereo, narrow, OUTPUT_RATE)
    assert np.corrcoef(rendered.audio[0], rendered.audio[1])[0, 1] > 0.999


def test_search_finds_the_loudest_point_below_the_linear_estimate(dense_song: np.ndarray) -> None:
    plan = master_plan("custom").model_copy(
        update={"target_lufs": -7.0, "ceiling_dbtp": -3.0, "clipper": "off"}
    )
    shaped = tone_and_dynamics(dense_song, plan, OUTPUT_RATE, [])
    start = plan.ceiling_dbtp - true_peak_dbtp(shaped)
    end = start + PEAK_REDUCTION_BOUND_DB

    def loudness(gain_db: float) -> float:
        limited = limit(shaped, gain_db, plan.ceiling_dbtp, OUTPUT_RATE, true_peak=False)
        return integrated_lufs(limited, OUTPUT_RATE)

    loudest = max(loudness(gain) for gain in np.linspace(start, end, 9))
    search = search_gain(shaped, OUTPUT_RATE, plan.target_lufs, plan.ceiling_dbtp, start, end)
    linear_estimate = plan.target_lufs - integrated_lufs(shaped, OUTPUT_RATE)
    assert search.gain_db < linear_estimate - 0.5
    assert search.loudness >= loudest - 0.05
    assert search.passes <= MAX_SEARCH_PASSES


def _tone_level_db(x: np.ndarray, freq_hz: float, rate_hz: int) -> float:
    mono = np.atleast_2d(x).mean(axis=0)
    spectrum = np.abs(np.fft.rfft(mono * np.hanning(mono.size))) ** 2
    freqs = np.fft.rfftfreq(mono.size, 1 / rate_hz)
    return float(10 * np.log10(spectrum[np.abs(freqs - freq_hz) <= 20.0].sum()))


def test_clipper_keeps_the_top_octave_where_nothing_clips() -> None:
    t = np.arange(OUTPUT_RATE * 6) / OUTPUT_RATE
    freqs = (1000.0, 5000.0, 10000.0, 15000.0, 19000.0)
    tones = sum(0.03 * np.sin(2 * np.pi * f * t) for f in freqs)
    burst = np.zeros_like(t)
    hit = slice(OUTPUT_RATE * 4, OUTPUT_RATE * 4 + OUTPUT_RATE // 20)
    burst[hit] = 0.7 * np.sin(2 * np.pi * 60.0 * t[hit])
    song = np.vstack([tones + burst, tones + burst])
    clipped, reduction_db = clip_peaks(song)
    assert reduction_db > 0
    quiet = slice(OUTPUT_RATE // 2, OUTPUT_RATE * 3)
    for freq in freqs:
        before = _tone_level_db(song[:, quiet], freq, OUTPUT_RATE)
        after = _tone_level_db(clipped[:, quiet], freq, OUTPUT_RATE)
        assert abs(after - before) <= 0.5, freq


def test_master_glue_moves_both_sides_together() -> None:
    rng = np.random.default_rng(4)
    stereo = rng.standard_normal((2, OUTPUT_RATE * 6)) * 0.03
    stereo[0, OUTPUT_RATE * 3 : OUTPUT_RATE * 4] *= 5.0
    plan = master_plan().model_copy(update={"glue": 100.0, "mono_bass_hz": None})
    glued = tone_and_dynamics(stereo, plan, OUTPUT_RATE, [])
    dry = tone_and_dynamics(stereo, plan.model_copy(update={"glue": 0.0}), OUTPUT_RATE, [])
    during = slice(round(3.2 * OUTPUT_RATE), round(3.9 * OUTPUT_RATE))

    def drop(channel: int) -> float:
        before = np.mean(dry[channel, during] ** 2)
        after = np.mean(glued[channel, during] ** 2)
        return float(10 * np.log10(before / after))

    assert drop(0) > 2.0
    assert drop(1) == pytest.approx(drop(0), abs=0.5)


def _shaped_level_db(changes: dict[str, object], freq_hz: float, side: bool) -> float:
    t = np.arange(OUTPUT_RATE * 4) / OUTPUT_RATE
    sine = 0.05 * np.sin(2 * np.pi * freq_hz * t)
    stereo = np.vstack([sine, -sine]) if side else np.vstack([sine, sine])
    flat = master_plan().model_copy(
        update={"glue": 0.0, "mono_bass_hz": None, "width": 0.0, "tilt_db": 0.0}
    )
    shaped = tone_and_dynamics(stereo, flat.model_copy(update=changes), OUTPUT_RATE, [])
    return float(10 * np.log10(np.mean(shaped[:, OUTPUT_RATE : 3 * OUTPUT_RATE] ** 2)))


def _master_tone_db(changes: dict[str, object], freq_hz: float, side: bool = False) -> float:
    """The level change one control makes against the same master chain with it flat."""
    return _shaped_level_db(changes, freq_hz, side) - _shaped_level_db({}, freq_hz, side)


@pytest.mark.parametrize(
    ("changes", "freq_hz", "expected_db"),
    [
        ({"tilt_db": 3.0}, 100.0, -1.5),
        ({"tilt_db": 3.0}, 12000.0, 1.5),
        ({"tilt_db": -2.0}, 100.0, 1.0),
        ({"low_db": 3.0}, 30.0, 3.0),
        ({"low_db": 3.0}, 2000.0, 0.0),
        ({"air_db": -3.0}, 19000.0, -3.0),
        ({"air_db": 3.0}, 1000.0, 0.0),
    ],
)
def test_master_tone_controls(
    changes: dict[str, float], freq_hz: float, expected_db: float
) -> None:
    assert _master_tone_db(changes, freq_hz) == pytest.approx(expected_db, abs=0.3)


def test_mono_bass_removes_low_side_only() -> None:
    assert _master_tone_db({"mono_bass_hz": 120}, 40.0, side=True) <= -12.0
    assert _master_tone_db({"mono_bass_hz": 120}, 1000.0, side=True) == pytest.approx(0.0, abs=0.1)
    assert _master_tone_db({"mono_bass_hz": 120}, 40.0) == pytest.approx(0.0, abs=0.1)
