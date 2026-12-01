"""Stored staging on range renders: reused only for the inputs it was measured with."""

from collections.abc import Callable, Mapping
from dataclasses import dataclass, replace
from typing import Literal

import numpy as np
import pytest

from app.dsp.errors import DspError, DspErrorCode
from app.dsp.mix import MixInputs, MixResult, render_mix
from app.dsp.models import BeatPlan, Buses, Clip, MixPlan, MixStaging, MixTrack, Sends
from app.dsp.resolve import resolve_track, style_buses
from app.dsp.timeline import ms_to_samples
from tests.dsp.mixing import BEAT_KEY, STEM_KEY, beat_plan, mix_plan, track
from tests.dsp.signals import SR, synthetic_beat, synthetic_vocal

SONG_S = 14.0
RANGE_MS = (5_000, 11_000)
NULL_LIMIT_DB = -60.0
OTHER_STEM_KEY = STEM_KEY.replace("ab000", "ab111")
OTHER_BEAT_KEY = BEAT_KEY.replace("cd000", "cd111")

Outcome = Literal["refused", "accepted"]


def _null_db(part: np.ndarray, full: np.ndarray) -> float:
    residual = float(np.max(np.abs(part - full)))
    if residual == 0:
        return -np.inf
    return 20 * np.log10(residual / float(np.max(np.abs(full))))


@dataclass(frozen=True)
class Song:
    tracks: tuple[MixTrack, ...]
    beat: BeatPlan
    buses: Buses
    solo: tuple[str, ...]
    variant: str
    stems: Mapping[str, np.ndarray]
    beat_audio: np.ndarray

    def plan(
        self, range_ms: tuple[int, int] | None = None, staging: MixStaging | None = None
    ) -> MixPlan:
        return mix_plan(
            list(self.tracks),
            beat=self.beat,
            buses=self.buses,
            variant=self.variant,
            range_ms=range_ms,
            solo=list(self.solo),
            staging=staging,
        )

    def inputs(self) -> MixInputs:
        return MixInputs(self.stems, self.beat_audio)


Change = Callable[[Song], Song]


def _track(track_id: str, **changes: object) -> Change:
    def change(song: Song) -> Song:
        tracks = tuple(t.model_copy(update=changes) if t.id == track_id else t for t in song.tracks)
        return replace(song, tracks=tracks)

    return change


def _raised_level_offset(track_id: str, lu: float) -> Change:
    def change(song: Song) -> Song:
        current = next(t for t in song.tracks if t.id == track_id).level_offset_lu
        return _track(track_id, level_offset_lu=current + lu)(song)

    return change


def _beat(**changes: object) -> Change:
    return lambda song: replace(song, beat=song.beat.model_copy(update=changes))


def _buses(**changes: object) -> Change:
    return lambda song: replace(song, buses=song.buses.model_copy(update=changes))


def _new_main_stem(song: Song) -> Song:
    stems = {**song.stems, "main1": np.roll(song.stems["main1"], SR // 2) * 0.7}
    return _track("main1", stem_key=OTHER_STEM_KEY)(replace(song, stems=stems))


def _new_beat(song: Song) -> Song:
    audio = synthetic_beat(SONG_S + 2, bpm=95.0, seed=5)
    return _beat(key=OTHER_BEAT_KEY)(replace(song, beat_audio=audio))


def _sends_off(song: Song) -> Song:
    off = Sends(reverb_db=None, delay_db=None)
    return replace(song, tracks=tuple(t.model_copy(update={"sends": off}) for t in song.tracks))


def _reverb_size(song: Song) -> Song:
    reverb = song.buses.reverb.model_copy(update={"size": 0.9})
    return _buses(reverb=reverb)(song)


def _delay_duck(song: Song) -> Song:
    delay = song.buses.delay.model_copy(update={"duck": 90.0})
    return _buses(delay=delay)(song)


CASES: list[tuple[str, Change, Outcome]] = [
    ("unchanged", lambda song: song, "accepted"),
    ("main trim +6 dB", _track("main1", gain_trim_db=6.0), "refused"),
    ("double auto-level off", _track("dbl1", auto_level=False), "refused"),
    ("ad-lib level offset +4 LU", _raised_level_offset("ad1", 4.0), "refused"),
    ("main offset +300 ms", _track("main1", offset_ms=800.0), "refused"),
    ("main nudge +20 ms", _track("main1", nudge_ms=20.0), "refused"),
    ("main clipped", _track("main1", clip=Clip(start_ms=1000.0, end_ms=9000.0)), "refused"),
    ("ad-lib panned hard left", _track("ad1", pan=-100.0), "refused"),
    ("ad-lib muted", _track("ad1", mute=True), "refused"),
    ("main soloed", lambda song: replace(song, solo=("main1",)), "refused"),
    ("new main stem", _new_main_stem, "refused"),
    ("beat trim +3 dB", _beat(gain_trim_db=3.0), "refused"),
    ("beat auto-level off", _beat(auto_level=False), "refused"),
    ("new beat", _new_beat, "refused"),
    ("sends off", _sends_off, "accepted"),
    ("reverb size 0.9", _reverb_size, "accepted"),
    ("glue 90", _buses(vocal_glue=90.0), "accepted"),
    ("beat ducking 6 dB full", _beat(duck=beat_plan("full", 6.0).duck), "accepted"),
    ("beat muted", _beat(mute=True), "accepted"),
    (
        "main sends louder",
        _track("main1", sends=Sends(reverb_db=-10.0, delay_db=-20.0)),
        "accepted",
    ),
    ("echo ducking 90%", _delay_duck, "accepted"),
    ("bypass variant", lambda song: replace(song, variant="bypass"), "accepted"),
]


@pytest.fixture(scope="module")
def song() -> Song:
    take = synthetic_vocal(SONG_S, seed=17, noise_dbfs=-58.0).audio * 0.5
    main, double, adlib = (resolve_track("trap", role) for role in ("main", "double", "adlib"))
    return Song(
        tracks=(
            track("main1", sends=main.sends, level_offset_lu=main.level_offset_lu, offset_ms=500.0),
            track("dbl1", "double", sends=double.sends, level_offset_lu=double.level_offset_lu),
            track("ad1", "adlib", sends=adlib.sends, level_offset_lu=adlib.level_offset_lu),
        ),
        beat=beat_plan("presence"),
        buses=style_buses("trap", 140.0).model_copy(update={"vocal_glue": 60.0}),
        solo=(),
        variant="processed",
        stems={"main1": take, "dbl1": take[::-1].copy(), "ad1": np.roll(take, SR)},
        beat_audio=synthetic_beat(SONG_S + 2, bpm=140.0),
    )


@pytest.fixture(scope="module")
def stored(song: Song) -> MixStaging:
    staging = render_mix(song.plan(), song.inputs()).staging
    return MixStaging.model_validate_json(staging.model_dump_json())


def _preview(song: Song, staging: MixStaging) -> tuple[Outcome, MixResult]:
    """The range with the stored staging; when that is refused, the range rendered fresh."""
    try:
        return "accepted", render_mix(song.plan(RANGE_MS, staging), song.inputs())
    except DspError as error:
        if error.code is not DspErrorCode.STAGING_STALE:
            raise
        return "refused", render_mix(song.plan(RANGE_MS), song.inputs())


@pytest.mark.parametrize(("name", "change", "expected"), CASES, ids=[c[0] for c in CASES])
def test_stored_staging_is_refused_or_the_preview_matches_the_full_render(
    song: Song, stored: MixStaging, name: str, change: Change, expected: Outcome
) -> None:
    changed = change(song)
    full = render_mix(changed.plan(), changed.inputs())
    cut = full.audio[:, ms_to_samples(RANGE_MS[0]) : ms_to_samples(RANGE_MS[1])]
    outcome, part = _preview(changed, stored)
    assert outcome == expected
    assert _null_db(part.audio, cut) <= NULL_LIMIT_DB
    if outcome == "accepted":
        assert part.staging == stored
    else:
        assert part.staging.basis == full.staging.basis != stored.basis


def test_a_full_render_never_takes_staging(song: Song, stored: MixStaging) -> None:
    with pytest.raises(ValueError, match="range renders only"):
        song.plan(staging=stored)


@pytest.mark.parametrize("variant", ["processed", "bypass"])
def test_a_range_without_staging_returns_the_full_mix_staging(song: Song, variant: str) -> None:
    changed = replace(song, variant=variant)
    full = render_mix(changed.plan(), changed.inputs()).staging
    part = render_mix(changed.plan(RANGE_MS), changed.inputs()).staging
    assert part.basis == full.basis
    assert part.tracks == full.tracks
    assert part.beat_gain_db == full.beat_gain_db
    assert part.vocal_active_db == pytest.approx(full.vocal_active_db, abs=1e-6)
    assert part.main_active_db == pytest.approx(full.main_active_db, abs=1e-6)


@pytest.mark.parametrize("change", [_sends_off, _reverb_size], ids=["sends off", "reverb size"])
def test_effect_tails_never_stale_the_staging_of_a_vocal_led_song(
    song: Song, change: Change
) -> None:
    vocal_led = replace(song, beat_audio=song.beat_audio[:, : round(SONG_S * SR / 2)])
    staging = render_mix(vocal_led.plan(), vocal_led.inputs()).staging
    changed = change(vocal_led)
    full = render_mix(changed.plan(), changed.inputs())
    part = render_mix(changed.plan(RANGE_MS, staging), changed.inputs())
    cut = full.audio[:, ms_to_samples(RANGE_MS[0]) : ms_to_samples(RANGE_MS[1])]
    assert full.staging == staging
    assert _null_db(part.audio, cut) <= NULL_LIMIT_DB
