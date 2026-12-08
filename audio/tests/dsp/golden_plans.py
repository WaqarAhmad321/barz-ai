"""Builds the plan and settings-hash goldens; tests compare against them and never write them.

They define /v1/dsp/plan's contract: every preset x role, the auto engineer on one analysis
per role, a walk of every macro, every master target, a mix plan, and the half-way rounding
cases of the settings hash. After an intended change, regenerate and review the diff:

    uv run python -m tests.dsp.golden_plans
"""

import json

from app.dsp.auto import HumMeasure, PlosiveMeasure, SibilanceMeasure, SpectrumBand, TakeAnalysis
from app.dsp.hashing import Json, canonical, settings_hash
from app.dsp.models import Role, Sends, TimeRange
from app.dsp.plan import (
    ROLES,
    MasterPlanRequest,
    MasterSettings,
    MixPlanRequest,
    PanSlot,
    TrackPlanRequest,
    TrackPlanResponse,
    hashed_json,
    resolve_plan,
)
from app.dsp.presets import MACRO_IDS, PRESETS, STYLE_IDS, MacroId, PresetId, StyleId
from app.dsp.resolve import style_buses
from tests.dsp.mixing import beat_plan, mix_plan, track
from tests.helpers import write_golden

PLANS_GOLDEN = "dsp_plans"
HASH_GOLDEN = "dsp_settings_hash"
MACRO_WALK = (0, 25, 50, 51, 75, 100)
ROUNDING_CASES: tuple[tuple[str, float], ...] = (
    ("gain_db", 0.125),
    ("gain_db", -0.125),
    ("gain_db", 2.675),
    ("gain_db", 1.005),
    ("gain_db", -0.004),
    ("gain_db", 3.0),
    ("cutoff_hz", 1.25),
    ("cutoff_hz", 0.05),
    ("start_ms", 2.45),
    ("start_ms", 1234.55),
    ("amount", 0.00005),
    ("amount", 0.12345),
    ("ratio", 2.00005),
)
ANALYSIS = TakeAnalysis(
    integrated_lufs=-27.5,
    active_level_dbfs=-25.0,
    noise_floor_dbfs=-58.0,
    snr_db=33.0,
    true_peak_dbtp=-4.2,
    clipped_sample_ratio=0.001,
    crest_factor_db=17.0,
    f0_median_hz=128.0,
    f0_p10_hz=104.0,
    hum=HumMeasure(fundamental_hz=50, level_dbfs=-60.0),
    sibilance=SibilanceMeasure(ratio_p95_db=-5.0, peak_hz=6200.0),
    plosives=PlosiveMeasure(per_minute=5.0),
    breaths=[TimeRange(start_ms=2400.0, end_ms=2750.0)],
    spectrum_third_octave_db=[
        SpectrumBand(hz=hz, db=db)
        for hz, db in (
            (160, 58.0),
            (200, 64.0),
            (250, 66.5),
            (315, 63.0),
            (400, 62.0),
            (500, 61.5),
            (630, 60.0),
            (800, 56.5),
            (1000, 53.7),
            (1250, 53.0),
            (1600, 52.0),
            (2000, 48.0),
            (2500, 45.0),
            (3150, 43.5),
            (4000, 42.0),
            (5000, 41.0),
            (8000, 37.0),
            (10000, 35.0),
            (12500, 32.0),
        )
    ],
)


def track_request(
    style: StyleId,
    role: Role,
    preset: PresetId | None = None,
    macros: dict[MacroId, int] | None = None,
    analysis: TakeAnalysis | None = None,
) -> TrackPlanRequest:
    return TrackPlanRequest(
        kind="track",
        style=style,
        role=role,
        preset=preset,
        macros=macros or {},
        overrides={},
        bypass={},
        analysis=analysis,
        slot=PanSlot(index=1, count=2),
    )


def _entry(request: TrackPlanRequest | MixPlanRequest | MasterPlanRequest) -> dict[str, Json]:
    response = resolve_plan(request).model_dump(mode="json", exclude={"dsp_version"})
    return {"request": request.model_dump(mode="json"), "response": response}


def _style_for(preset: PresetId) -> StyleId:
    return next((style for style in STYLE_IDS if style == preset), "trap")


def plans_golden() -> dict[str, Json]:
    sends = Sends(reverb_db=-20.0, delay_db=-24.0)
    mix = mix_plan(
        [track(sends=sends, offset_ms=250.0), track("dbl1", "double", pan=-60.0)],
        beat=beat_plan("presence"),
        buses=style_buses("trap", 140.0),
        range_ms=(4000, 19000),
    )
    custom = MasterSettings(
        target="custom",
        target_lufs=-12.5,
        ceiling_dbtp=-1.5,
        tilt_db=0.5,
        low_db=-1.0,
        air_db=1.5,
        glue=40.0,
        width=10.0,
        mono_bass_hz=160,
        clipper="on",
        output_rate=48000,
    )
    named = [
        custom.model_copy(update={"target": target, "target_lufs": None, "ceiling_dbtp": None})
        for target in ("streaming", "apple", "loud", "club")
    ]
    return {
        "tracks": [
            _entry(track_request(_style_for(preset), role, preset))
            for preset in PRESETS
            for role in ROLES
        ],
        "auto": [_entry(track_request("trap", role, analysis=ANALYSIS)) for role in ROLES],
        "macros": [
            _entry(track_request("clean", "main", macros={macro: value}))
            for macro in MACRO_IDS
            for value in MACRO_WALK
        ],
        "master": [
            _entry(MasterPlanRequest(kind="master", settings=settings))
            for settings in (*named, custom)
        ],
        "mix": [_entry(MixPlanRequest(kind="mix", plan=mix))],
    }


def settings_hash_golden() -> dict[str, Json]:
    response = resolve_plan(track_request("trap", "main"))
    assert isinstance(response, TrackPlanResponse)
    plan = hashed_json(response.plan)
    return {
        "plan": plan,
        "hash": settings_hash(plan),
        "rounding": [
            {"key": key, "value": value, "canonical": canonical(value, key)}
            for key, value in ROUNDING_CASES
        ],
    }


def as_json(document: dict[str, Json]) -> Json:
    """The document as it reads back from its file."""
    loaded: Json = json.loads(json.dumps(document))
    return loaded


def main() -> None:
    write_golden(PLANS_GOLDEN, plans_golden())
    write_golden(HASH_GOLDEN, settings_hash_golden())


if __name__ == "__main__":
    main()
