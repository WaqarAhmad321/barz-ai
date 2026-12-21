import { createContext, use } from "react";
import type { StemName, TakeRole } from "@barz/shared";

// One mute/solo/volume state for the song: the timeline lanes, the stems tray and, in its slice,
// the console strips (app-ui.md → Studio v2).
export type StemLaneId = `stem-${StemName}`;
export type LaneId = "beat" | TakeRole | StemLaneId;

export const TAKE_LANE_IDS: readonly LaneId[] = ["main", "double", "adlib"];
export const MAX_LANE_VOLUME = 1.5;

export function stemLaneId(name: StemName): StemLaneId {
  return `stem-${name}`;
}

export interface LaneMix {
  readonly muted: readonly LaneId[];
  readonly soloed: readonly LaneId[];
  readonly volumes: Readonly<Partial<Record<LaneId, number>>>;
}

export const EMPTY_LANE_MIX: LaneMix = { muted: [], soloed: [], volumes: {} };

function toggled(lanes: readonly LaneId[], lane: LaneId): LaneId[] {
  return lanes.includes(lane) ? lanes.filter((item) => item !== lane) : [...lanes, lane];
}

export function toggleMute(mix: LaneMix, lane: LaneId): LaneMix {
  return { ...mix, muted: toggled(mix.muted, lane) };
}

export function toggleSolo(mix: LaneMix, lane: LaneId): LaneMix {
  return { ...mix, soloed: toggled(mix.soloed, lane) };
}

export function muteLanes(mix: LaneMix, lanes: readonly LaneId[]): LaneMix {
  return { ...mix, muted: [...mix.muted, ...lanes.filter((lane) => !mix.muted.includes(lane))] };
}

export function unmuteLanes(mix: LaneMix, lanes: readonly LaneId[]): LaneMix {
  return { ...mix, muted: mix.muted.filter((lane) => !lanes.includes(lane)) };
}

// A lane that leaves the song (a closed split's stems) takes its mute, solo and volume with it.
export function dropLanes(mix: LaneMix, lanes: readonly LaneId[]): LaneMix {
  const dropped = new Set<string>(lanes);
  const volumes = Object.fromEntries(
    Object.entries(mix.volumes).filter(([lane]) => !dropped.has(lane)),
  );
  return {
    muted: mix.muted.filter((lane) => !lanes.includes(lane)),
    soloed: mix.soloed.filter((lane) => !lanes.includes(lane)),
    volumes,
  };
}

export function setLaneVolume(mix: LaneMix, lane: LaneId, volume: number): LaneMix {
  const clamped = Math.min(MAX_LANE_VOLUME, Math.max(0, volume));
  return { ...mix, volumes: { ...mix.volumes, [lane]: clamped } };
}

export function laneVolume(mix: LaneMix, lane: LaneId): number {
  return mix.volumes[lane] ?? 1;
}

// A page's level offset per lane on the transport, in dB (the console's faders while it is open).
export type LaneTrims = Readonly<Partial<Record<LaneId, number>>>;

const DB_PER_GAIN_DECADE = 20;

export function laneGain(mix: LaneMix, trims: LaneTrims | null, lane: LaneId): number {
  const trimDb = trims?.[lane] ?? 0;
  return laneVolume(mix, lane) * 10 ** (trimDb / DB_PER_GAIN_DECADE);
}

// Mute wins over solo; while any lane is soloed, only soloed lanes sound.
export function laneAudible(mix: LaneMix, lane: LaneId): boolean {
  if (mix.muted.includes(lane)) {
    return false;
  }
  return mix.soloed.length === 0 || mix.soloed.includes(lane);
}

export interface LaneMixValue {
  readonly mix: LaneMix;
  readonly toggleMute: (lane: LaneId) => void;
  readonly toggleSolo: (lane: LaneId) => void;
  readonly setVolume: (lane: LaneId, volume: number) => void;
}

export const LaneMixContext = createContext<LaneMixValue | null>(null);

export function useLaneMix(): LaneMixValue {
  const value = use(LaneMixContext);
  if (value === null) {
    throw new Error("useLaneMix needs the studio's session provider above it.");
  }
  return value;
}
