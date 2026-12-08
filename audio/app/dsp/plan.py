"""Plan resolution behind /v1/dsp/plan and /v1/dsp/presets: the one implementation of presets,
macros, the auto engineer and the settings hash.

The server sends a track's style, role, preset, macros, overrides, bypass and analysis (or a
mix plan, or master settings) and stores the resolved plan with its hash. Render calls carry
both, and a render refuses a plan whose hash doesn't match (422 `plan_hash_mismatch`).
"""

from typing import Annotated, Literal, Self

from pydantic import Field, JsonValue, ValidationError, model_validator

from app.dsp.auto import TakeAnalysis, auto_engineer
from app.dsp.errors import DspError, DspErrorCode
from app.dsp.hashing import Json, settings_hash
from app.dsp.models import (
    DEFAULT_STAGE_ORDER,
    MAX_TRACKS,
    STAGE_ORDER,
    Action,
    Buses,
    ChainPlan,
    DspModel,
    MasterPlan,
    MasterTarget,
    MixPlan,
    ReorderableStage,
    Role,
    Sends,
)
from app.dsp.presets import (
    MACRO_BASELINE,
    MACRO_IDS,
    MACRO_MAX,
    MACRO_MIN,
    PRESETS,
    STYLE_IDS,
    MacroId,
    PresetId,
    StyleId,
    default_pan,
    default_preset,
    macro_defaults,
)
from app.dsp.resolve import (
    MASTER_TARGETS,
    ResolvedTrack,
    master_plan,
    resolve_track,
    style_buses,
    target_levels,
)
from app.dsp.version import dsp_version

MAX_STAGE_PARAMS = 16
ROLES: tuple[Role, ...] = ("main", "double", "adlib")
MacroValue = Annotated[int, Field(ge=MACRO_MIN, le=MACRO_MAX)]
StageSettings = Annotated[dict[str, JsonValue], Field(max_length=MAX_STAGE_PARAMS)]


def hashed_json(plan: DspModel) -> Json:
    """What a plan hash covers: the plan without the fields at their default. A field added
    later defaults to the old behaviour, so a plan stored before it keeps its hash."""
    json: Json = plan.model_dump(mode="json", exclude_defaults=True)
    return json


def plan_hash(plan: DspModel) -> str:
    return settings_hash(hashed_json(plan))


def require_plan_hash(plan: DspModel, claimed: str) -> None:
    actual = plan_hash(plan)
    if actual != claimed:
        raise DspError(
            DspErrorCode.PLAN_HASH_MISMATCH,
            f"The plan hashes to {actual}, not {claimed}. Send the plan exactly as "
            "/v1/dsp/plan returned it, with its plan_hash.",
        )


class PanSlot(DspModel):
    """The track's place among the mix's tracks of its role, in add order."""

    index: int = Field(ge=0, lt=MAX_TRACKS)
    count: int = Field(ge=1, le=MAX_TRACKS)

    @model_validator(mode="after")
    def _inside(self) -> Self:
        if self.index >= self.count:
            raise ValueError("slot.index must be below slot.count")
        return self


class TrackPlanRequest(DspModel):
    kind: Literal["track"]
    style: StyleId
    role: Role
    preset: PresetId | None
    macros: dict[MacroId, MacroValue]
    overrides: dict[str, StageSettings] = Field(max_length=len(STAGE_ORDER))
    bypass: dict[str, bool] = Field(max_length=len(STAGE_ORDER))
    stage_order: list[ReorderableStage] | None = Field(
        default=None, max_length=len(DEFAULT_STAGE_ORDER)
    )
    analysis: TakeAnalysis | None
    slot: PanSlot

    @model_validator(mode="after")
    def _resolves(self) -> Self:
        try:
            resolve_track_request(self)
        except ValidationError as error:
            first = error.errors()[0]
            field = ".".join(str(part) for part in first["loc"])
            raise ValueError(f"{field}: {first['msg']}") from error
        return self


class TrackPlanResponse(DspModel):
    kind: Literal["track"]
    dsp_version: str
    preset: PresetId
    plan: ChainPlan
    plan_hash: str
    sends: Sends
    level_offset_lu: float
    macros: dict[MacroId, int]
    actions: list[Action]
    default_pan: float


class MixPlanRequest(DspModel):
    kind: Literal["mix"]
    plan: MixPlan


class MixPlanResponse(DspModel):
    kind: Literal["mix"]
    dsp_version: str
    plan: MixPlan
    plan_hash: str


class MasterSettings(DspModel):
    """The master section as the mix stores it; loudness and ceiling only for a custom target."""

    target: MasterTarget
    target_lufs: float | None = Field(ge=-20, le=-7)
    ceiling_dbtp: float | None = Field(ge=-3, le=-0.5)
    tilt_db: float = Field(ge=-3, le=3)
    low_db: float = Field(ge=-3, le=3)
    air_db: float = Field(ge=-3, le=3)
    glue: float = Field(ge=0, le=100)
    width: float = Field(ge=-100, le=50)
    mono_bass_hz: Literal[80, 120, 160] | None
    clipper: Literal["auto", "on", "off"]
    output_rate: Literal[44100, 48000]

    @model_validator(mode="after")
    def _levels(self) -> Self:
        target_levels(self.target, self.target_lufs, self.ceiling_dbtp)
        return self


class MasterPlanRequest(DspModel):
    kind: Literal["master"]
    settings: MasterSettings


class MasterPlanResponse(DspModel):
    kind: Literal["master"]
    dsp_version: str
    plan: MasterPlan
    plan_hash: str


PlanRequest = Annotated[
    TrackPlanRequest | MixPlanRequest | MasterPlanRequest, Field(discriminator="kind")
]
PlanResponse = TrackPlanResponse | MixPlanResponse | MasterPlanResponse


def resolve_track_request(
    request: TrackPlanRequest,
) -> tuple[PresetId, ResolvedTrack, list[Action]]:
    preset_id = request.preset or default_preset(request.style, request.role)
    auto = (
        None
        if request.analysis is None
        else auto_engineer(request.role, PRESETS[preset_id], request.analysis)
    )
    resolved = resolve_track(
        request.style,
        request.role,
        preset_id,
        auto=auto,
        macros=dict(request.macros),
        overrides={stage: dict(params) for stage, params in request.overrides.items()},
        bypass=dict(request.bypass),
        stage_order=request.stage_order,
    )
    return preset_id, resolved, [] if auto is None else auto.actions


def resolve_master(settings: MasterSettings) -> MasterPlan:
    lufs, ceiling = target_levels(settings.target, settings.target_lufs, settings.ceiling_dbtp)
    return MasterPlan(
        **settings.model_dump(exclude={"target_lufs", "ceiling_dbtp"}),
        target_lufs=lufs,
        ceiling_dbtp=ceiling,
    )


def resolve_plan(request: TrackPlanRequest | MixPlanRequest | MasterPlanRequest) -> PlanResponse:
    if isinstance(request, TrackPlanRequest):
        preset_id, resolved, actions = resolve_track_request(request)
        return TrackPlanResponse(
            kind="track",
            dsp_version=dsp_version(),
            preset=preset_id,
            plan=resolved.chain,
            plan_hash=plan_hash(resolved.chain),
            sends=resolved.sends,
            level_offset_lu=resolved.level_offset_lu,
            macros=resolved.macros,
            actions=actions,
            default_pan=default_pan(request.role, request.slot.index, request.slot.count),
        )
    if isinstance(request, MixPlanRequest):
        return MixPlanResponse(
            kind="mix",
            dsp_version=dsp_version(),
            plan=request.plan,
            plan_hash=plan_hash(request.plan),
        )
    master = resolve_master(request.settings)
    return MasterPlanResponse(
        kind="master", dsp_version=dsp_version(), plan=master, plan_hash=plan_hash(master)
    )


class PresetEntry(DspModel):
    id: PresetId
    name: str
    description: str
    kind: Literal["style", "track"]
    macro_defaults: dict[Role, dict[MacroId, int]]


class TargetEntry(DspModel):
    target: MasterTarget
    target_lufs: float
    ceiling_dbtp: float


class PresetCatalogue(DspModel):
    """What GET /mix/presets serves, plus the defaults the server stores on create: each
    style's buses (the server sets delay.bpm from the beat) and the master section."""

    dsp_version: str
    styles: list[StyleId]
    presets: list[PresetEntry]
    default_presets: dict[StyleId, dict[Role, PresetId]]
    macros: list[MacroId]
    macro_baseline: int
    style_buses: dict[StyleId, Buses]
    targets: list[TargetEntry]
    master: MasterPlan


def preset_catalogue() -> PresetCatalogue:
    return PresetCatalogue(
        dsp_version=dsp_version(),
        styles=list(STYLE_IDS),
        presets=[
            PresetEntry(
                id=preset.id,
                name=preset.name,
                description=preset.description,
                kind=preset.kind,
                macro_defaults={role: macro_defaults(preset, role) for role in ROLES},
            )
            for preset in PRESETS.values()
        ],
        default_presets={
            style: {role: default_preset(style, role) for role in ROLES} for style in STYLE_IDS
        },
        macros=list(MACRO_IDS),
        macro_baseline=MACRO_BASELINE,
        style_buses={style: style_buses(style, None) for style in STYLE_IDS},
        targets=[
            TargetEntry(target=target, target_lufs=lufs, ceiling_dbtp=ceiling)
            for target, (lufs, ceiling) in MASTER_TARGETS.items()
        ],
        master=master_plan(),
    )
