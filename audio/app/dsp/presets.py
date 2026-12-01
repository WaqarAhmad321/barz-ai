"""Style and track presets as data, per spec §6.5. Baselines are for the main role."""

from dataclasses import dataclass, field
from typing import Literal

from app.dsp.models import DelayNote, Role

StyleId = Literal["clean", "trap", "drill", "boom_bap", "lofi"]
PresetId = Literal["clean", "trap", "drill", "boom_bap", "lofi", "phone_radio", "adlib_hype"]
ReverbType = Literal["tight", "room", "hall"]
MacroId = Literal["clean", "presence", "warmth", "air", "de_ess", "space", "punch", "thicken"]

MACRO_IDS: tuple[MacroId, ...] = (
    "clean",
    "presence",
    "warmth",
    "air",
    "de_ess",
    "space",
    "punch",
    "thicken",
)
MACRO_BASELINE = 50
MACRO_MIN = 0
MACRO_MAX = 100

DOUBLE_LEVEL_LU = -6.0
ADLIB_LEVEL_LU = -4.0
DOUBLE_HIGH_PASS_DELTA_HZ = 60.0
ADLIB_HIGH_PASS_DELTA_HZ = 40.0
DOUBLE_SEND_DELTA_DB = 3.0
ADLIB_SEND_DELTA_DB = 4.0
DOUBLE_DE_ESS_DELTA_DB = -3.0
DOUBLE_MUD_DELTA_DB = -2.0
DOUBLE_MUD_HZ = 300.0
MUD_Q = 1.4
ADLIB_PRESENCE_DELTA_DB = 1.5
ADLIB_PEAK_RATIO_FACTOR = 1.5
DOUBLE_THICKEN = 60
DOUBLE_PAIR_PAN = 60.0
ADLIB_PAN = 45.0

REVERB_SHAPES: dict[ReverbType, tuple[float, float, float]] = {
    "tight": (0.25, 0.7, 10.0),
    "room": (0.45, 0.55, 20.0),
    "hall": (0.75, 0.45, 35.0),
}


@dataclass(frozen=True)
class Preset:
    id: PresetId
    name: str
    description: str
    kind: Literal["style", "track"]
    high_pass_hz: float
    peak_ratio: float
    leveler_ratio: float
    parallel_blend_db: float
    warmth_db: float
    presence_db: float
    presence_hz: float
    air_db: float
    drive_db: float
    bias: float
    saturation_mix: float
    reverb_type: ReverbType | None
    reverb_send_db: float | None
    delay_note: DelayNote
    delay_send_db: float | None
    delay_duck: float = 0.0
    low_pass_hz: float | None = None
    bit_depth: float | None = None
    vocal_over_beat_lu: float | None = None
    level_from_main_lu: float | None = None
    macro_defaults: dict[MacroId, int] = field(default_factory=dict)


PRESETS: dict[PresetId, Preset] = {
    "clean": Preset(
        "clean",
        "Clean",
        "Natural and clear: gentle control, a little air, a small room.",
        "style",
        80,
        4,
        2,
        -24,
        0.5,
        2,
        4000,
        2,
        3,
        0.0,
        0.2,
        "room",
        -22,
        "1/4",
        -32,
        vocal_over_beat_lu=2.0,
    ),
    "trap": Preset(
        "trap",
        "Trap",
        "Upfront and bright, with a dotted-eighth echo that ducks under the words.",
        "style",
        90,
        5,
        2.5,
        -18,
        0,
        3,
        4500,
        4,
        6,
        0.0,
        0.3,
        "tight",
        -24,
        "1/8d",
        -24,
        delay_duck=60,
        vocal_over_beat_lu=1.0,
    ),
    "drill": Preset(
        "drill",
        "Drill",
        "Hard and forward: tight control, mid bite and a ducked eighth delay.",
        "style",
        100,
        6,
        3,
        -15,
        -0.5,
        3.5,
        3200,
        3,
        8,
        0.0,
        0.35,
        "tight",
        -28,
        "1/8",
        -26,
        delay_duck=70,
        vocal_over_beat_lu=1.0,
    ),
    "boom_bap": Preset(
        "boom_bap",
        "Boom-bap",
        "Warm and punchy with tape-like grit and a roomy quarter echo.",
        "style",
        75,
        4,
        2,
        -20,
        1.5,
        1.5,
        3500,
        1,
        6,
        0.2,
        0.4,
        "room",
        -20,
        "1/4",
        -30,
        vocal_over_beat_lu=2.5,
    ),
    "lofi": Preset(
        "lofi",
        "Lo-fi",
        "Dusty and soft: rolled-off top, 12-bit grit and a hall that sits back.",
        "style",
        120,
        4,
        2,
        -22,
        2,
        1,
        3000,
        -2,
        9,
        0.25,
        0.5,
        "hall",
        -18,
        "1/4",
        -26,
        low_pass_hz=7000,
        bit_depth=12,
        vocal_over_beat_lu=-1.0,
    ),
    "phone_radio": Preset(
        "phone_radio",
        "Phone/Radio",
        "A narrow, crunchy band like a phone line or an old radio.",
        "track",
        450,
        6,
        3,
        -12,
        0,
        4,
        2000,
        0,
        12,
        0.0,
        0.6,
        None,
        None,
        "1/8",
        -30,
        low_pass_hz=3400,
    ),
    "adlib_hype": Preset(
        "adlib_hype",
        "Ad-lib hype",
        "Bright, squashed and wide, with a big ducked echo.",
        "track",
        150,
        8,
        3,
        -12,
        0,
        4,
        4000,
        3,
        9,
        0.0,
        0.45,
        "room",
        -20,
        "1/8d",
        -18,
        delay_duck=50,
        level_from_main_lu=ADLIB_LEVEL_LU,
    ),
}

STYLE_IDS: tuple[StyleId, ...] = ("clean", "trap", "drill", "boom_bap", "lofi")
ROLE_LEVEL_LU: dict[Role, float] = {"main": 0.0, "double": DOUBLE_LEVEL_LU, "adlib": ADLIB_LEVEL_LU}
ROLE_HIGH_PASS_DELTA_HZ: dict[Role, float] = {
    "main": 0.0,
    "double": DOUBLE_HIGH_PASS_DELTA_HZ,
    "adlib": ADLIB_HIGH_PASS_DELTA_HZ,
}
ROLE_SEND_DELTA_DB: dict[Role, float] = {
    "main": 0.0,
    "double": DOUBLE_SEND_DELTA_DB,
    "adlib": ADLIB_SEND_DELTA_DB,
}


def default_preset(style: StyleId, role: Role) -> PresetId:
    return "adlib_hype" if role == "adlib" else style


def macro_defaults(preset: Preset, role: Role) -> dict[MacroId, int]:
    defaults: dict[MacroId, int] = {macro: MACRO_BASELINE for macro in MACRO_IDS}
    defaults["thicken"] = DOUBLE_THICKEN if role == "double" else 0
    defaults.update(preset.macro_defaults)
    return defaults


def default_pan(role: Role, index_in_role: int, count_in_role: int) -> float:
    """Two or more doubles spread ±60, one double stays centred; ad-libs alternate ±45."""
    if role == "double" and count_in_role >= 2:
        return -DOUBLE_PAIR_PAN if index_in_role % 2 == 0 else DOUBLE_PAIR_PAN
    if role == "adlib":
        return -ADLIB_PAN if index_in_role % 2 == 0 else ADLIB_PAN
    return 0.0


def level_offset_lu(style: StyleId, preset: Preset, role: Role) -> float:
    """Loudness of the track over the beat in its active blocks, before the artist's trim."""
    main_offset = PRESETS[style].vocal_over_beat_lu or 0.0
    if preset.vocal_over_beat_lu is not None and role == "main":
        main_offset = preset.vocal_over_beat_lu
    if preset.level_from_main_lu is not None:
        return main_offset + preset.level_from_main_lu
    return main_offset + ROLE_LEVEL_LU[role]
