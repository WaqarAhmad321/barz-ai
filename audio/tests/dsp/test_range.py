from dataclasses import dataclass, field

import numpy as np
import pytest

from app.dsp.chain import render_chain
from app.dsp.denoise import CHUNK_SAMPLES
from app.dsp.mix import ArrayAudio, MixInputs, render_mix
from app.dsp.models import MixStaging, Sends
from app.dsp.presets import PRESETS, STYLE_IDS
from app.dsp.range import GRID_SAMPLES, full_window, range_window
from app.dsp.resolve import resolve_track, style_buses
from app.dsp.timeline import ms_to_samples
from tests.dsp.mixing import beat_plan, mix_plan, track
from tests.dsp.signals import SR, synthetic_beat, synthetic_vocal

TAKE_S = 36.0
RANGE_MS = (round(CHUNK_SAMPLES / SR * 1000) - 6000, round(CHUNK_SAMPLES / SR * 1000) + 9000)
COMBINATIONS = [
    *((style, role, None) for style in STYLE_IDS for role in ("main", "double", "adlib")),
    ("trap", "main", "phone_radio"),
    ("drill", "adlib", "adlib_hype"),
]


def _null_db(part: np.ndarray, full: np.ndarray) -> float:
    residual = float(np.max(np.abs(part - full)))
    if residual == 0:
        return -np.inf
    return 20 * np.log10(residual / float(np.max(np.abs(full))))


@pytest.fixture(scope="module")
def take() -> np.ndarray:
    return synthetic_vocal(TAKE_S, seed=17, noise_dbfs=-58.0).audio * 0.5


@pytest.mark.parametrize(("style", "role", "preset"), COMBINATIONS)
def test_range_render_matches_full(
    take: np.ndarray, style: str, role: str, preset: str | None
) -> None:
    plan = resolve_track(style, role, preset).chain  # type: ignore[arg-type]
    assert plan.denoise.enabled
    full = render_chain(take, plan, full_window(take.size)).audio
    start, end = ms_to_samples(RANGE_MS[0]), ms_to_samples(RANGE_MS[1])
    window = range_window(start, end, take.size, 3.0)
    assert window.window_start % GRID_SAMPLES == 0
    part = render_chain(take, plan, window).audio
    assert part.shape == full[:, start:end].shape
    assert _null_db(part, full[:, start:end]) <= -60


def test_range_with_rider_and_multiband_matches_full(take: np.ndarray) -> None:
    plan = resolve_track("trap", "main", bypass={"rider": False, "multiband": False}).chain
    full = render_chain(take, plan, full_window(take.size)).audio
    start, end = ms_to_samples(RANGE_MS[0]), ms_to_samples(RANGE_MS[1])
    part = render_chain(take, plan, range_window(start, end, take.size, 3.0)).audio
    assert _null_db(part, full[:, start:end]) <= -60


@pytest.mark.parametrize("style", STYLE_IDS)
def test_mix_range_matches_full(take: np.ndarray, style: str) -> None:
    main = resolve_track(style, "main")  # type: ignore[arg-type]
    double = resolve_track(style, "double")  # type: ignore[arg-type]
    stem = render_chain(take, main.chain, full_window(take.size)).audio
    doubled = render_chain(take[::-1].copy(), double.chain, full_window(take.size)).audio
    tracks = [
        track("main1", sends=main.sends, level_offset_lu=main.level_offset_lu, offset_ms=500.0),
        track(
            "dbl1", "double", sends=double.sends, level_offset_lu=double.level_offset_lu, pan=-60.0
        ),
    ]
    buses = style_buses(style, 92.0)  # type: ignore[arg-type]
    inputs = MixInputs({"main1": stem, "dbl1": doubled}, synthetic_beat(TAKE_S + 2, bpm=92.0))
    full_plan = mix_plan(tracks, beat=beat_plan("presence"), buses=buses)
    full = render_mix(full_plan, inputs)
    range_plan = mix_plan(
        tracks, beat=beat_plan("presence"), buses=buses, range_ms=(14_000, 29_000)
    )
    part = render_mix(range_plan, inputs)
    start, end = ms_to_samples(14_000), ms_to_samples(29_000)
    assert part.track_gains == full.track_gains
    assert _null_db(part.audio, full.audio[:, start:end]) <= -60


def test_mix_range_with_long_echoes_still_matches(take: np.ndarray) -> None:
    stem = render_chain(take, resolve_track("lofi", "main").chain, full_window(take.size)).audio
    buses = style_buses("lofi", None)
    buses = buses.model_copy(
        update={"delay": buses.delay.model_copy(update={"ms": 900.0, "feedback": 0.5})}
    )
    tracks = [track(sends=Sends(reverb_db=-12.0, delay_db=-6.0))]
    inputs = MixInputs({"main1": stem}, None)
    full = render_mix(mix_plan(tracks, beat=beat_plan(key=None), buses=buses), inputs)
    part = render_mix(
        mix_plan(tracks, beat=beat_plan(key=None), buses=buses, range_ms=(20_000, 30_000)), inputs
    )
    start, end = ms_to_samples(20_000), ms_to_samples(30_000)
    assert _null_db(part.audio, full.audio[:, start:end]) <= -60


def test_every_preset_is_covered() -> None:
    assert {preset for _, _, preset in COMBINATIONS if preset} | set(STYLE_IDS) == set(PRESETS)


@dataclass
class _CountingAudio:
    inner: ArrayAudio
    reads: list[tuple[int, int]] = field(default_factory=list)

    @property
    def channels(self) -> int:
        return self.inner.channels

    @property
    def length(self) -> int:
        return self.inner.length

    def read(self, start: int, stop: int) -> np.ndarray:
        self.reads.append((start, stop))
        return self.inner.read(start, stop)

    def release(self) -> None:
        return None


@pytest.mark.parametrize("variant", ["processed", "bypass"])
def test_range_with_stored_staging_matches_full_and_reads_only_the_window(
    take: np.ndarray, variant: str
) -> None:
    main = resolve_track("trap", "main")
    double = resolve_track("trap", "double")
    stems = {
        "main1": render_chain(take, main.chain, full_window(take.size)).audio,
        "dbl1": render_chain(take[::-1].copy(), double.chain, full_window(take.size)).audio,
    }
    tracks = [
        track("main1", sends=main.sends, level_offset_lu=main.level_offset_lu, offset_ms=500.0),
        track("dbl1", "double", sends=double.sends, level_offset_lu=double.level_offset_lu),
    ]
    buses = style_buses("trap", 140.0)
    beat = synthetic_beat(TAKE_S + 2, bpm=140.0)
    full = render_mix(
        mix_plan(tracks, beat=beat_plan("presence"), buses=buses, variant=variant),
        MixInputs(stems, beat),
    )
    staging = MixStaging.model_validate_json(full.staging.model_dump_json())
    counted = {key: _CountingAudio(ArrayAudio(value)) for key, value in stems.items()}
    range_ms = (14_000, 29_000)
    plan = mix_plan(
        tracks,
        beat=beat_plan("presence"),
        buses=buses,
        variant=variant,
        range_ms=range_ms,
        staging=staging,
    )
    part = render_mix(plan, MixInputs(counted, beat))
    start, end = ms_to_samples(range_ms[0]), ms_to_samples(range_ms[1])
    assert part.track_gains == full.track_gains
    assert part.staging == full.staging
    assert _null_db(part.audio, full.audio[:, start:end]) <= -60
    for source in counted.values():
        span = max(stop for _, stop in source.reads) - min(first for first, _ in source.reads)
        assert span <= part.window.window_length


def test_staging_must_match_the_tracks() -> None:
    staging = MixStaging(
        basis="0" * 64, beat_gain_db=0.0, vocal_active_db=None, main_active_db=None, tracks=[]
    )
    with pytest.raises(ValueError, match="every track"):
        mix_plan([track()], range_ms=(0, 10_000), staging=staging)
