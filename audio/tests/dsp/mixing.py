"""Helpers that build mix plans and inputs for tests."""

from app.dsp.models import (
    BeatPlan,
    Buses,
    Clip,
    Duck,
    MixPlan,
    MixStaging,
    MixTrack,
    RenderRange,
    Sends,
)
from app.dsp.resolve import style_buses

STEM_KEY = "stems/ab/ab000000000000000000000000000000.flac"
BEAT_KEY = "beats/cd/cd000000000000000000000000000000.flac"


def track(
    track_id: str = "main1",
    role: str = "main",
    offset_ms: float = 0.0,
    sends: Sends | None = None,
    **changes: object,
) -> MixTrack:
    base = MixTrack(
        id=track_id,
        role=role,  # type: ignore[arg-type]
        stem_key=STEM_KEY,
        offset_ms=offset_ms,
        nudge_ms=0.0,
        clip=None,
        gain_trim_db=0.0,
        auto_level=True,
        level_offset_lu=2.0,
        pan=0.0,
        mute=False,
        sends=sends or Sends(reverb_db=None, delay_db=None),
    )
    return base.model_copy(update=changes)


def beat_plan(duck_mode: str = "off", depth_db: float = 3.0, **changes: object) -> BeatPlan:
    base = BeatPlan(
        key=BEAT_KEY,
        gain_trim_db=0.0,
        auto_level=True,
        mute=False,
        duck=Duck(mode=duck_mode, depth_db=depth_db),  # type: ignore[arg-type]
    )
    return base.model_copy(update=changes)


def mix_plan(
    tracks: list[MixTrack],
    beat: BeatPlan | None = None,
    buses: Buses | None = None,
    variant: str = "processed",
    range_ms: tuple[int, int] | None = None,
    solo: list[str] | None = None,
    staging: MixStaging | None = None,
) -> MixPlan:
    return MixPlan(
        variant=variant,  # type: ignore[arg-type]
        range=None if range_ms is None else RenderRange(start_ms=range_ms[0], end_ms=range_ms[1]),
        solo=solo or [],
        beat=beat or beat_plan(),
        tracks=tracks,
        buses=buses or style_buses("clean", 90.0).model_copy(update={"vocal_glue": 0.0}),
        staging=staging,
    )


def clip(start_ms: float, end_ms: float) -> Clip:
    return Clip(start_ms=start_ms, end_ms=end_ms)
