import { z } from "zod";
import {
  REORDERABLE_STAGES,
  eqBand,
  trackPatch,
  type MixTrack,
  type TrackPatch,
} from "@barz/shared";
import type {
  AutoCode,
  ChainStageId,
  MacroId,
  ParamSpec,
  ReorderableStage,
  StageEntry,
} from "./stage-registry";

export type ParamSource = "override" | "macro" | "auto" | null;
export type Bell = z.infer<typeof eqBand>;

const MACRO_BASELINE = 50;
const BELL_AUTO: readonly AutoCode[] = ["eq_mud", "eq_box", "eq_harsh"];
const bellList = z.array(eqBand);

type Settings = Readonly<Record<string, unknown>>;

function stageOverrides(track: MixTrack, stage: ChainStageId): Settings {
  const overrides: Readonly<Record<string, Settings | undefined>> = track.overrides;
  return overrides[stage] ?? {};
}

function planParams(track: MixTrack, stage: ChainStageId): Settings {
  return track.plan[stage]?.params ?? {};
}

function numberOrNull(value: unknown): number | null {
  return typeof value === "number" ? value : null;
}

// What the knob shows: the artist's override (saved or still on its way), else the resolved plan.
export function paramValue(track: MixTrack, stage: ChainStageId, key: string): number | null {
  const override = stageOverrides(track, stage)[key];
  return override === undefined
    ? numberOrNull(planParams(track, stage)[key])
    : numberOrNull(override);
}

// Thicken is absolute (0 = no doubler); the other macros sit at 50 when they change nothing.
function macroMoved(macro: MacroId, value: number): boolean {
  return macro === "thicken" ? value > 0 : value !== MACRO_BASELINE;
}

function autoActed(track: MixTrack, codes: readonly AutoCode[]): boolean {
  return track.auto.actions.some((action) => codes.includes(action.code));
}

// Which layer set a value, in the order the plan resolves them: override > macro > auto.
export function paramSource(track: MixTrack, stage: ChainStageId, spec: ParamSpec): ParamSource {
  if (spec.key in stageOverrides(track, stage)) return "override";
  if (spec.macro !== undefined && macroMoved(spec.macro, track.macros[spec.macro])) return "macro";
  if (spec.auto !== undefined && autoActed(track, spec.auto)) return "auto";
  return null;
}

export function stageIsOn(track: MixTrack, entry: StageEntry): boolean {
  if (entry.toggle === "locked") return true;
  const bypass: Readonly<Record<string, boolean | undefined>> = track.bypass;
  if (bypass[entry.id] === true) return false;
  if (entry.toggle === "bypass") return true;
  const forced = stageOverrides(track, entry.id).enabled;
  if (typeof forced === "boolean") return forced;
  return planParams(track, entry.id).enabled !== false;
}

export function stageHasOverrides(track: MixTrack, stage: ChainStageId): boolean {
  return Object.keys(stageOverrides(track, stage)).length > 0;
}

function asTrackPatch(patch: unknown): TrackPatch | null {
  const parsed = trackPatch.safeParse(patch);
  return parsed.success ? parsed.data : null;
}

// Off goes through the bypass map; on clears the bypass and, for a stage the preset may leave
// off, also sets its own `enabled`.
export function togglePatch(entry: StageEntry, on: boolean): TrackPatch | null {
  if (entry.toggle === "locked") return null;
  if (!on) return asTrackPatch({ bypass: { [entry.id]: true } });
  return asTrackPatch(
    entry.toggle === "enable"
      ? { bypass: { [entry.id]: false }, overrides: { [entry.id]: { enabled: true } } }
      : { bypass: { [entry.id]: false } },
  );
}

// `null` clears the override, so the value goes back to macro, auto or preset.
export function overridePatch(
  stage: ChainStageId,
  key: string,
  value: number | readonly Bell[] | null,
): TrackPatch | null {
  return asTrackPatch({ overrides: { [stage]: { [key]: value } } });
}

export function resetStagePatch(stage: ChainStageId): TrackPatch | null {
  return asTrackPatch({ overrides: { [stage]: null } });
}

export function bells(track: MixTrack): readonly Bell[] {
  const override = stageOverrides(track, "eq_corrective").bells;
  const parsed = bellList.safeParse(override ?? planParams(track, "eq_corrective").bells);
  return parsed.success ? parsed.data : [];
}

export function bellsSource(track: MixTrack): ParamSource {
  if ("bells" in stageOverrides(track, "eq_corrective")) return "override";
  return autoActed(track, BELL_AUTO) ? "auto" : null;
}

function signed(value: number, digits: number): string {
  const text = Math.abs(value).toFixed(digits);
  if (Number(text) === 0) return text;
  return `${value < 0 ? "−" : "+"}${text}`;
}

export function formatParam(spec: Pick<ParamSpec, "display" | "step">, value: number): string {
  const digits = spec.step < 0.1 ? 2 : spec.step < 1 ? 1 : 0;
  switch (spec.display) {
    case "db":
      return `${signed(value, Math.max(digits, 1))} dB`;
    case "hz":
      return value >= 1000 ? `${(value / 1000).toFixed(1)} kHz` : `${Math.round(value)} Hz`;
    case "ms":
      return `${value.toFixed(digits)} ms`;
    case "ratio":
      return `${value.toFixed(1)}:1`;
    case "percent":
      return `${Math.round(value * 100)}%`;
    case "bits":
      return `${Math.round(value)}-bit`;
    case "lufs":
      return `${value.toFixed(1)} LUFS`;
    case "dbtp":
      return `${value.toFixed(1)} dBTP`;
    case "pan":
      return value === 0 ? "C" : `${value < 0 ? "L" : "R"}${String(Math.abs(Math.round(value)))}`;
    case "number":
      return value.toFixed(digits);
  }
}

// Swaps a movable stage with its neighbour; `null` when it is already at that end.
export function movePatch(
  order: readonly ReorderableStage[],
  stage: ReorderableStage,
  step: -1 | 1,
): TrackPatch | null {
  const from = order.indexOf(stage);
  const to = from + step;
  const other = order[to];
  if (from < 0 || other === undefined) return null;
  const next = [...order];
  next[to] = stage;
  next[from] = other;
  return asTrackPatch({ stage_order: next });
}

export function orderIsDefault(order: readonly ReorderableStage[]): boolean {
  return order.every((stage, index) => REORDERABLE_STAGES[index] === stage);
}

export function resetOrderPatch(): TrackPatch | null {
  return asTrackPatch({ stage_order: null });
}
