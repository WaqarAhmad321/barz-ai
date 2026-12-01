import {
  CHAIN_BOUNDS,
  DUCK_MODES,
  MACROS,
  MASTER_TARGETS,
  MIX_BOUNDS,
  type MixPatch,
  type TrackPatch,
} from "./mix.js";

type ControlValue = number | boolean | string;

interface Bound {
  readonly min: number;
  readonly max: number;
}

const MACRO_BOUND: Bound = { min: 0, max: 100 };

// A control the engineer feedback may suggest, as the PATCH it becomes.
export type ControlPatch =
  | { readonly scope: "mix"; readonly patch: MixPatch }
  | { readonly scope: "track"; readonly track_id: string; readonly patch: TrackPatch };

function inBound(value: ControlValue, bound: Bound): number | null {
  return typeof value === "number" &&
    Number.isFinite(value) &&
    value >= bound.min &&
    value <= bound.max
    ? value
    : null;
}

function nested(keys: readonly string[], value: unknown): Record<string, unknown> {
  const [first = "", ...rest] = keys;
  return { [first]: rest.length === 0 ? value : nested(rest, value) };
}

function trackControl(rest: readonly string[], value: ControlValue): TrackPatch | null {
  const [field, a, b] = rest;
  const bounded = (bound: Bound) => inBound(value, bound);
  switch (field) {
    case "gain_trim_db":
    case "pan":
    case "nudge_ms": {
      const bound = {
        gain_trim_db: MIX_BOUNDS.track_gain_trim_db,
        pan: MIX_BOUNDS.pan,
        nudge_ms: MIX_BOUNDS.nudge_ms,
      }[field];
      const number = bounded(bound);
      return rest.length === 1 && number !== null ? { [field]: number } : null;
    }
    case "mute":
    case "auto_level":
      return rest.length === 1 && typeof value === "boolean" ? { [field]: value } : null;
    case "macros": {
      const number = bounded(MACRO_BOUND);
      return rest.length === 2 &&
        MACROS.some((macro) => macro === a) &&
        number !== null &&
        Number.isInteger(number)
        ? { macros: { [a ?? ""]: number } }
        : null;
    }
    case "sends": {
      const number = bounded(MIX_BOUNDS.send_db);
      return rest.length === 2 && (a === "reverb_db" || a === "delay_db") && number !== null
        ? { sends: { [a]: number } }
        : null;
    }
    case "overrides": {
      if (rest.length !== 3 || a === undefined || b === undefined) return null;
      const params: Record<string, Bound> | undefined = (
        CHAIN_BOUNDS as Record<string, Record<string, Bound>>
      )[a];
      const bound = params?.[b];
      const number = bound === undefined ? null : bounded(bound);
      return number === null ? null : { overrides: { [a]: { [b]: number } } };
    }
    default:
      return null;
  }
}

const MIX_NUMBERS: Record<string, Bound> = {
  "beat.gain_trim_db": MIX_BOUNDS.beat_gain_trim_db,
  "beat.duck.depth_db": MIX_BOUNDS.duck_depth_db,
  "buses.vocal_glue": MIX_BOUNDS.vocal_glue,
  "buses.reverb.predelay_ms": MIX_BOUNDS.reverb_predelay_ms,
  "buses.reverb.size": MIX_BOUNDS.reverb_size,
  "buses.reverb.damping": MIX_BOUNDS.reverb_damping,
  "buses.reverb.tone_hz": MIX_BOUNDS.tone_hz,
  "buses.delay.ms": MIX_BOUNDS.delay_ms,
  "buses.delay.feedback": MIX_BOUNDS.delay_feedback,
  "buses.delay.tone_hz": MIX_BOUNDS.tone_hz,
  "buses.delay.duck": MIX_BOUNDS.delay_duck,
  "master.lufs": MIX_BOUNDS.master_lufs,
  "master.ceiling_dbtp": MIX_BOUNDS.master_ceiling_dbtp,
  "master.tilt_db": MIX_BOUNDS.master_shelf_db,
  "master.low_db": MIX_BOUNDS.master_shelf_db,
  "master.air_db": MIX_BOUNDS.master_shelf_db,
  "master.glue": MIX_BOUNDS.master_glue,
  "master.width": MIX_BOUNDS.master_width,
};

const MIX_CHOICES: Record<string, readonly string[]> = {
  "beat.duck.mode": DUCK_MODES,
  "master.target": MASTER_TARGETS,
};

// Turns a control path and value into the PATCH that applies it, or null when the path is
// unknown, names a track that isn't in the mix, or the value is out of its bounds.
export function controlPatch(
  path: string,
  value: ControlValue,
  trackIds: readonly string[],
): ControlPatch | null {
  const parts = path.split(".");
  if (parts[0] === "tracks") {
    const [, trackId, ...rest] = parts;
    if (trackId === undefined || !trackIds.includes(trackId)) return null;
    const patch = trackControl(rest, value);
    return patch === null ? null : { scope: "track", track_id: trackId, patch };
  }
  const bound = MIX_NUMBERS[path];
  if (bound !== undefined) {
    const number = inBound(value, bound);
    return number === null ? null : { scope: "mix", patch: nested(parts, number) };
  }
  const choices = MIX_CHOICES[path];
  if (choices !== undefined && typeof value === "string" && choices.includes(value)) {
    return { scope: "mix", patch: nested(parts, value) };
  }
  return null;
}
