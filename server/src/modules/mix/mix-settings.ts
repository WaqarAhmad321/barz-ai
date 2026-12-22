import {
  AUTO_ACTION_CODES,
  OPT_IN_STAGES,
  REORDERABLE_STAGES,
  mix as mixContract,
  type Mix,
  type MixPatch,
  type Take,
  type TrackPatch,
} from "@barz/shared";
import type { DspAction, DspBuses, PresetCatalogue } from "./dsp-client.js";
import type { MixRecord, TrackRecord } from "./mix.repository.js";

type Plain = Record<string, unknown>;

function isPlain(value: unknown): value is Plain {
  return typeof value === "object" && value !== null && !Array.isArray(value);
}

// Merges a patch into settings: objects merge, anything else (including `null`) replaces.
export function mergeSettings(target: Plain, patch: object): Plain {
  const result: Plain = { ...target };
  for (const [key, value] of Object.entries(patch)) {
    if (value === undefined) continue;
    const current = result[key];
    result[key] = isPlain(value) && isPlain(current) ? mergeSettings(current, value) : value;
  }
  return result;
}

export function definedOnly<T>(values: Record<string, T | undefined>): Record<string, T> {
  return Object.fromEntries(
    Object.entries(values).filter((entry): entry is [string, T] => entry[1] !== undefined),
  );
}

export type Overrides = Record<string, Record<string, unknown>>;

// Chain overrides as a JSON Merge Patch: `null` clears a parameter, or a whole stage.
export function mergeOverrides(current: Overrides, patch: object): Overrides {
  const result: Overrides = {};
  const stages = new Set([...Object.keys(current), ...Object.keys(patch)]);
  for (const stage of stages) {
    const change: unknown = Reflect.get(patch, stage);
    if (change === null) continue;
    const params: Plain = { ...current[stage] };
    if (isPlain(change)) {
      for (const [name, value] of Object.entries(change)) {
        if (value === null) {
          params[name] = undefined;
        } else if (value !== undefined) {
          params[name] = value;
        }
      }
    }
    const kept = Object.fromEntries(
      Object.entries(params).filter(([, value]) => value !== undefined),
    );
    if (Object.keys(kept).length > 0) {
      result[stage] = kept;
    }
  }
  return result;
}

export const DEFAULT_STYLE = "clean";
export const DEFAULT_BEAT = {
  gain_trim_db: 0,
  auto_level: true,
  mute: false,
  duck: { mode: "presence", depth_db: 3 },
};
export const NO_FEEDBACK = {
  status: "none",
  render_id: null,
  ai_notes: null,
  items: [],
  generated_at: null,
};

// The mix's buses in the contract's shape: the delay's BPM is the beat's, filled at render time.
export function busesFromStyle(buses: DspBuses): Plain {
  const { note, ms, slap_ms, feedback, tone_hz, wide, duck } = buses.delay;
  return { ...buses, delay: { note, ms, slap_ms, feedback, tone_hz, wide, duck } };
}

// Bus settings added after launch, at the values that keep an older mix sounding as it did.
const LATER_BUS_SETTINGS = { reverb: { duck_db: 0 }, delay: { slap_ms: 100 } };

function busesDto(buses: Plain): Plain {
  return mergeSettings(LATER_BUS_SETTINGS, buses);
}

export function masterFromCatalogue(catalogue: PresetCatalogue): Plain {
  const master = catalogue.master;
  return {
    target: master.target,
    lufs: master.target_lufs,
    ceiling_dbtp: master.ceiling_dbtp,
    tilt_db: master.tilt_db,
    low_db: master.low_db,
    air_db: master.air_db,
    glue: master.glue,
    width: master.width,
    mono_bass_hz: master.mono_bass_hz === null ? "off" : String(master.mono_bass_hz),
    clipper: master.clipper,
    output_rate: master.output_rate,
  };
}

// A named target sets its own loudness and ceiling; `custom` keeps the artist's.
export function applyMasterPatch(
  current: Plain,
  patch: NonNullable<MixPatch["master"]>,
  catalogue: PresetCatalogue,
): Plain {
  const merged = mergeSettings(current, patch);
  const next: Plain = isPlain(merged) ? merged : current;
  const named = catalogue.targets.find((target) => target.target === next.target);
  if (patch.target !== undefined && patch.target !== "custom" && named !== undefined) {
    return { ...next, lufs: named.target_lufs, ceiling_dbtp: named.ceiling_dbtp };
  }
  return next;
}

const ACTION_CODES: ReadonlySet<string> = new Set(AUTO_ACTION_CODES);

function actionDto(action: DspAction) {
  const value = action.value === null ? "" : ` = ${String(action.value)}`;
  return {
    code: action.code,
    measured: action.measured,
    unit: action.unit ?? "",
    setting: `${action.setting ?? action.code}${value}`,
  };
}

// The rider and the multiband compressor count as bypassed until the artist turns them on.
function effectiveBypass(bypass: Record<string, boolean>): Record<string, boolean> {
  return { ...Object.fromEntries(OPT_IN_STAGES.map((stage) => [stage, true])), ...bypass };
}

export function trackDto(track: TrackRecord, take: Take | undefined) {
  const bypass = effectiveBypass(track.bypass);
  const plan = Object.fromEntries(
    Object.entries(track.resolved.plan)
      .filter(([stage]) => stage !== "stage_order")
      .map(([stage, params]) => [stage, { bypass: bypass[stage] ?? false, params }]),
  );
  return {
    id: track.id,
    take_id: track.take_id,
    role: take?.role ?? track.role,
    take_missing: take === undefined,
    preset: track.preset,
    macros: track.resolved.macros,
    overrides: track.overrides,
    bypass,
    stage_order: track.stage_order ?? [...REORDERABLE_STAGES],
    gain_trim_db: track.gain_trim_db,
    auto_level: track.auto_level,
    pan: track.pan,
    mute: track.mute,
    nudge_ms: track.nudge_ms,
    clip: track.clip,
    sends: track.sends,
    auto: {
      analysis_id: track.auto.analysis_id,
      analyzer_version: track.auto.analyzer_version,
      actions: track.auto.actions.filter((action) => ACTION_CODES.has(action.code)).map(actionDto),
      status: track.auto.status,
    },
    auto_gain_db: track.auto_gain_db,
    plan,
  };
}

export function mixDto(
  mix: MixRecord,
  beatId: string | null,
  takes: ReadonlyMap<string, Take>,
): Mix {
  return mixContract.parse({
    id: mix.id,
    song_id: mix.song_id,
    revision: mix.revision,
    style: mix.style,
    beat_id: beatId,
    beat: mix.beat,
    tracks: mix.tracks.map((track) => trackDto(track, takes.get(track.take_id))),
    buses: busesDto(mix.buses),
    master: mix.master,
    feedback: {
      ...mix.feedback,
      generated_at:
        mix.feedback.generated_at instanceof Date
          ? mix.feedback.generated_at.toISOString()
          : (mix.feedback.generated_at ?? null),
    },
    created_at: mix.created_at.toISOString(),
    updated_at: mix.updated_at.toISOString(),
  });
}

// Track fields a patch changes that the chain plan depends on.
export function changesPlan(patch: TrackPatch): boolean {
  return (
    patch.take_id !== undefined ||
    patch.preset !== undefined ||
    patch.macros !== undefined ||
    patch.overrides !== undefined ||
    patch.bypass !== undefined ||
    patch.stage_order !== undefined
  );
}
