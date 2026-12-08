from pathlib import Path

import numpy as np
import pytest
from pedalboard import Delay

from app.dsp.audio_io import conform, read_audio, write_wav_float
from app.dsp.dynamic_band import dynamic_band
from app.dsp.errors import DspError
from app.dsp.filters import db_to_gain, run_plugins
from app.dsp.meters import block_loudness, integrated_lufs
from app.dsp.mix import (
    MixInputs,
    beat_duck_settings,
    delay_feedback,
    delay_time_s,
    listen_gain_db,
    pan_gains,
    render_mix,
)
from app.dsp.models import Buses, DelayBus, Sends
from app.dsp.resolve import style_buses
from tests.dsp.mixing import beat_plan, clip, mix_plan, track
from tests.dsp.signals import (
    SR,
    band_level_db,
    rms_db,
    seconds,
    synthetic_beat,
    synthetic_vocal,
    voiced,
)

FLOAT32_BUS_ATOL = float(np.finfo(np.float32).eps)


def _vocal(duration_s: float = 20.0, seed: int = 7) -> np.ndarray:
    return synthetic_vocal(duration_s, seed=seed, lead_silence_s=0.5).audio[None, :] * 0.4


def test_offsets_land_on_the_sample() -> None:
    stem = np.zeros((1, SR * 2))
    stem[0, 0] = 0.5
    plan = mix_plan([track(offset_ms=1234.0, nudge_ms=10.0, auto_level=False)], variant="bypass")
    result = render_mix(plan, MixInputs({"main1": stem}, None))
    assert int(np.argmax(np.abs(result.audio[0]))) == round(1.244 * SR)


def test_offsets_across_sample_rates() -> None:
    beat_44k = np.zeros((2, 44100 * 3))
    beat_44k[:, 44100] = 0.8
    beat = conform(beat_44k, 44100, 2)
    stem = np.zeros((1, SR * 2))
    stem[0, 0] = 0.5
    plan = mix_plan(
        [track(offset_ms=1000.0, auto_level=False, gain_trim_db=-60.0)],
        beat=beat_plan(auto_level=False),
        variant="bypass",
    )
    result = render_mix(plan, MixInputs({"main1": stem}, beat))
    assert result.length == pytest.approx(3 * SR, abs=1)
    assert abs(int(np.argmax(np.abs(result.audio[0]))) - SR) <= 1


def test_clip_plays_only_its_part_with_fades() -> None:
    stem = np.ones((1, SR * 3)) * 0.25
    plan = mix_plan([track(clip=clip(1000, 2000), auto_level=False)], variant="bypass")
    out = render_mix(plan, MixInputs({"main1": stem}, None)).audio[0]
    left, _ = pan_gains(0.0, 1)
    assert np.all(out[: SR - 1] == 0)
    assert np.all(out[2 * SR + 1 :] == 0)
    assert out[SR] == 0.0
    assert out[SR + 240] == pytest.approx(0.25 * left)
    assert np.all(np.diff(out[SR : SR + 240]) >= 0)


def _solo_loudness(plan_kwargs: dict, inputs: MixInputs, solo: list[str]) -> np.ndarray:
    plan = mix_plan(**plan_kwargs, solo=solo)
    return block_loudness(render_mix(plan, inputs).audio, SR)


def test_auto_gain_hits_the_style_offset() -> None:
    vocal = _vocal(24.0)
    double = _vocal(24.0, seed=8)
    adlib = _vocal(24.0, seed=9) * 0.1
    beat = synthetic_beat(24.0) * 0.5
    tracks = [
        track("main1", level_offset_lu=2.0),
        track("dbl1", "double", level_offset_lu=2.0 - 6.0, pan=-60.0),
        track("adl1", "adlib", level_offset_lu=2.0 - 4.0, pan=45.0),
    ]
    inputs = MixInputs({"main1": vocal, "dbl1": double, "adl1": adlib}, beat)
    kwargs = {"tracks": tracks, "variant": "bypass"}
    full = render_mix(mix_plan(**kwargs), inputs)
    beat_only = render_mix(mix_plan(**kwargs, solo=["beat"]), inputs).audio
    assert integrated_lufs(beat_only, SR) == pytest.approx(-20.0, abs=0.1)
    beat_blocks = block_loudness(beat_only, SR)
    for track_id, offset in (("main1", 2.0), ("dbl1", -4.0), ("adl1", -2.0)):
        blocks = _solo_loudness(kwargs, inputs, [track_id])
        finite = np.isfinite(blocks) & (blocks > -70)
        active = finite & (blocks >= np.percentile(blocks[finite], 95) - 15)
        assert float(np.median(blocks[active] - beat_blocks[active])) == pytest.approx(
            offset, abs=0.5
        )
    gains = {gain.track_id: gain for gain in full.track_gains}
    assert gains["main1"].over_beat_lu == pytest.approx(2.0, abs=0.5)


def test_trim_adds_to_auto_and_auto_off_uses_trim_alone() -> None:
    vocal = _vocal(10.0)
    beat = synthetic_beat(10.0)
    inputs = MixInputs({"main1": vocal}, beat)
    auto = render_mix(mix_plan([track()]), inputs).track_gains[0]
    trimmed = render_mix(mix_plan([track(gain_trim_db=1.5)]), inputs).track_gains[0]
    manual = render_mix(mix_plan([track(gain_trim_db=-3.0, auto_level=False)]), inputs).track_gains[
        0
    ]
    assert trimmed.effective_gain_db == pytest.approx(auto.effective_gain_db + 1.5)
    assert manual.effective_gain_db == -3.0


def test_float_overs_survive_in_work_file(tmp_path: Path) -> None:
    vocal = _vocal(8.0)
    plan = mix_plan([track(auto_level=False, gain_trim_db=12.0)], beat=beat_plan(mute=True))
    result = render_mix(plan, MixInputs({"main1": vocal * 4}, synthetic_beat(8.0)))
    assert np.max(np.abs(result.audio)) > 1.0
    path = tmp_path / "work.wav"
    write_wav_float(path, result.audio, SR)
    restored, rate = read_audio(path)
    assert rate == SR
    assert np.max(np.abs(restored)) == pytest.approx(np.max(np.abs(result.audio)), rel=1e-6)


@pytest.mark.parametrize(
    ("bpm", "note", "expected"),
    [(90.0, "1/8d", 0.5), (120.0, "1/4", 0.5), (140.0, "1/16", 60 / 140 / 4)],
)
def test_delay_time_from_bpm_is_exact(bpm: float, note: str, expected: float) -> None:
    delay = style_buses("trap", bpm).delay.model_copy(update={"note": note})
    seconds_value, synced = delay_time_s(delay)
    assert synced
    assert seconds_value == pytest.approx(expected, abs=1e-12)
    impulse = np.zeros((2, SR * 2))
    impulse[:, 100] = 1.0
    echoed = run_plugins(impulse, SR, [Delay(seconds_value, 0.0, 1.0)])
    assert abs(int(np.argmax(echoed[0])) - (100 + round(expected * SR))) <= 1


def test_delay_without_bpm_uses_milliseconds() -> None:
    delay = DelayBus(note="1/8", ms=250.0, bpm=None, feedback=0.2, tone_hz=6000, wide=False, duck=0)
    assert delay_time_s(delay) == (0.25, False)


def test_presence_ducking_depth_and_recovery() -> None:
    beat = (
        synthetic_beat(10.0, bpm=96.0)
        + np.vstack([np.random.default_rng(1).standard_normal(SR * 10)] * 2) * 0.02
    )
    key = np.zeros(SR * 10)
    key[2 * SR : 6 * SR] = voiced(150.0, 4.0, -20.0)
    settings = beat_duck_settings("presence", 3.0, -20.0)
    ducked = dynamic_band(beat, SR, settings, key=key).audio
    during = slice(3 * SR, round(5.5 * SR))
    drop = band_level_db(beat[:, during], 1000, 5000) - band_level_db(ducked[:, during], 1000, 5000)
    assert drop == pytest.approx(3.0, abs=1.0)
    low = band_level_db(beat[:, during], 20, 200) - band_level_db(ducked[:, during], 20, 200)
    assert abs(low) <= 0.1
    after = slice(round(6.3 * SR), 10 * SR)
    assert np.allclose(ducked[:, after], beat[:, after])


def test_ducking_off_leaves_the_beat_gain_applied() -> None:
    beat = synthetic_beat(8.0)
    inputs = MixInputs({"main1": _vocal(8.0)}, beat)
    result = render_mix(mix_plan([track()], solo=["beat"]), inputs)
    expected = beat * db_to_gain(result.beat_gain_db)
    np.testing.assert_allclose(
        result.audio[:, : beat.shape[-1]], expected, rtol=0, atol=FLOAT32_BUS_ATOL
    )


def test_mute_silences_the_track_and_its_sends() -> None:
    sends = Sends(reverb_db=-10.0, delay_db=-10.0)
    inputs = MixInputs({"main1": _vocal(8.0)}, synthetic_beat(8.0))
    plan = mix_plan([track(sends=sends, mute=True)], beat=beat_plan(mute=True))
    assert not np.any(render_mix(plan, inputs).audio)


def test_solo_plays_only_soloed_tracks() -> None:
    inputs = MixInputs({"main1": _vocal(8.0), "dbl1": _vocal(8.0, seed=3)}, synthetic_beat(8.0))
    tracks = [track(), track("dbl1", "double")]
    both = render_mix(mix_plan(tracks, variant="bypass"), inputs)
    alone = render_mix(mix_plan(tracks, variant="bypass", solo=["dbl1"]), inputs)
    left, right = pan_gains(0.0, 1)
    gain = db_to_gain(alone.track_gains[1].effective_gain_db)
    expected = np.vstack([inputs.stems["dbl1"][0] * left, inputs.stems["dbl1"][0] * right]) * gain
    np.testing.assert_allclose(
        alone.audio[:, : expected.shape[-1]], expected, rtol=0, atol=FLOAT32_BUS_ATOL
    )
    assert both.track_gains == alone.track_gains


def test_ducked_echoes_dip_under_the_vocal() -> None:
    vocal = np.zeros((1, SR * 12))
    vocal[0, 2 * SR : 5 * SR] = voiced(150.0, 3.0, -18.0)
    buses = style_buses("trap", 90.0)
    plain = buses.model_copy(
        update={"delay": buses.delay.model_copy(update={"duck": 0.0}), "vocal_glue": 0.0}
    )
    ducked = buses.model_copy(
        update={"delay": buses.delay.model_copy(update={"duck": 60.0}), "vocal_glue": 0.0}
    )
    sends = Sends(reverb_db=None, delay_db=-6.0)
    inputs = MixInputs({"main1": vocal}, None)
    dry = render_mix(
        mix_plan([track(sends=Sends(reverb_db=None, delay_db=None))], buses=plain), inputs
    ).audio
    width = dry.shape[-1]
    wet_plain = (
        render_mix(mix_plan([track(sends=sends)], buses=plain), inputs).audio[:, :width] - dry
    )
    wet_ducked = (
        render_mix(mix_plan([track(sends=sends)], buses=ducked), inputs).audio[:, :width] - dry
    )
    wet_ducked = wet_ducked[:, : wet_plain.shape[-1]]
    during = slice(3 * SR, round(4.8 * SR))
    gap = slice(round(5.6 * SR), 7 * SR)

    def level(x: np.ndarray) -> float:
        return float(10 * np.log10(np.mean(x**2) + 1e-30))

    assert level(wet_plain[:, during]) - level(wet_ducked[:, during]) >= 4.0
    assert abs(level(wet_plain[:, gap]) - level(wet_ducked[:, gap])) <= 1.0


def _wet(buses: Buses, sends: Sends, vocal: np.ndarray) -> np.ndarray:
    """What the sends add to the mix: the render with sends minus the dry render."""
    inputs = MixInputs({"main1": vocal}, None)
    dry_plan = mix_plan([track(sends=Sends(reverb_db=None, delay_db=None))], buses=buses)
    dry = render_mix(dry_plan, inputs).audio
    wet = render_mix(mix_plan([track(sends=sends)], buses=buses), inputs).audio
    return wet[:, : dry.shape[-1]] - dry


def test_slapback_is_one_short_echo_at_slap_ms() -> None:
    slap = style_buses("trap", 90.0).delay.model_copy(
        update={"note": "slap", "slap_ms": 120.0, "feedback": 0.5, "wide": False, "duck": 0.0}
    )
    assert delay_time_s(slap) == (0.12, False)
    assert delay_feedback(slap) == 0.2
    buses = style_buses("trap", 90.0).model_copy(update={"delay": slap, "vocal_glue": 0.0})
    vocal = np.zeros((1, SR * 4))
    burst = seconds(0.01)
    vocal[0, SR : SR + burst] = voiced(1000.0, 0.01, -12.0) * np.hanning(burst)
    wet = _wet(buses, Sends(reverb_db=None, delay_db=0.0), vocal)[0]
    first_echo = SR + seconds(0.12)
    peak = int(np.argmax(np.abs(wet)))
    assert abs(peak - (first_echo + burst // 2)) <= seconds(0.003)
    assert not np.any(np.abs(wet[: first_echo - seconds(0.01)]) > 1e-4)
    echo = slice(first_echo - seconds(0.01), first_echo + seconds(0.03))
    second = slice(first_echo + seconds(0.11), first_echo + seconds(0.15))
    assert rms_db(wet[second]) - rms_db(wet[echo]) <= -13.0


def test_ducked_reverb_dips_under_the_vocal_and_returns_in_the_gap() -> None:
    vocal = np.zeros((1, SR * 10))
    vocal[0, 2 * SR : 5 * SR] = voiced(150.0, 3.0, -18.0)
    base = style_buses("lofi", 90.0)
    plain = base.model_copy(update={"vocal_glue": 0.0})
    ducked = base.model_copy(
        update={"vocal_glue": 0.0, "reverb": base.reverb.model_copy(update={"duck_db": 9.0})}
    )
    sends = Sends(reverb_db=-6.0, delay_db=None)
    wet_plain = _wet(plain, sends, vocal)
    wet_ducked = _wet(ducked, sends, vocal)
    during = slice(3 * SR, round(4.8 * SR))
    gap = slice(round(5.3 * SR), 6 * SR)
    assert rms_db(wet_plain[:, during]) - rms_db(wet_ducked[:, during]) >= 4.0
    assert abs(rms_db(wet_plain[:, gap]) - rms_db(wet_ducked[:, gap])) <= 1.0


def test_range_outside_the_song_and_too_long_mixes_fail() -> None:
    inputs = MixInputs({"main1": _vocal(8.0)}, synthetic_beat(8.0))
    with pytest.raises(DspError) as outside:
        render_mix(mix_plan([track()], range_ms=(5_000, 15_000)), inputs)
    assert outside.value.code == "invalid_range"
    long_stem = np.zeros((1, 2 * SR))
    with pytest.raises(DspError) as too_long:
        render_mix(mix_plan([track(offset_ms=599_000.0)]), MixInputs({"main1": long_stem}, None))
    assert too_long.value.code == "mix_too_long"


def test_mix_length_includes_effect_tail() -> None:
    inputs = MixInputs({"main1": _vocal(8.0)}, None)
    sends = Sends(reverb_db=-12.0, delay_db=-12.0)
    with_tail = render_mix(mix_plan([track(sends=sends)], beat=beat_plan(key=None)), inputs)
    dry = render_mix(mix_plan([track()], beat=beat_plan(key=None)), inputs)
    assert dry.length == seconds(8.0)
    assert seconds(8.0) < with_tail.length <= seconds(12.0)


@pytest.mark.parametrize(("level_db", "expected_db"), [(-35.0, 40.0), (55.0, -40.0)])
def test_beat_auto_gain_is_clamped_like_tracks(level_db: float, expected_db: float) -> None:
    beat = synthetic_beat(8.0) * db_to_gain(level_db)
    inputs = MixInputs({"main1": _vocal(8.0)}, beat)
    result = render_mix(mix_plan([track()], solo=["beat"], variant="bypass"), inputs)
    assert result.beat_gain_db == expected_db


def test_vocal_glue_moves_both_sides_together() -> None:
    steady = voiced(150.0, 6.0, -26.0)
    burst = steady.copy()
    burst[2 * SR : 3 * SR] *= db_to_gain(14.0)
    inputs = MixInputs({"left": burst[None, :], "right": steady[None, :]}, None)
    tracks = [
        track("left", pan=-100.0, auto_level=False),
        track("right", pan=100.0, auto_level=False),
    ]
    buses = style_buses("clean", 90.0)

    def render(glue: float) -> np.ndarray:
        plan = mix_plan(
            tracks, beat=beat_plan(key=None), buses=buses.model_copy(update={"vocal_glue": glue})
        )
        return render_mix(plan, inputs).audio

    glued, dry = render(100.0), render(0.0)
    during = slice(round(2.2 * SR), round(2.9 * SR))
    left_drop = rms_db(dry[0, during]) - rms_db(glued[0, during])
    right_drop = rms_db(dry[1, during]) - rms_db(glued[1, during])
    assert left_drop > 3.0
    assert right_drop == pytest.approx(left_drop, abs=0.5)


@pytest.mark.parametrize("peak_db", [2.45649, -0.4996, 0.0004, -1.0])
def test_listen_gain_never_lifts_the_peak_over_minus_1_dbfs(peak_db: float) -> None:
    audio = np.zeros((2, 100))
    audio[0, 10] = db_to_gain(peak_db)
    listened = audio * db_to_gain(listen_gain_db(audio))
    assert np.max(np.abs(listened)) <= db_to_gain(-1.0)
