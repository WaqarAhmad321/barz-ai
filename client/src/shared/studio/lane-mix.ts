import { createContext, use } from "react";
import type { TakeRole } from "@barz/shared";

// One mute/solo state for the song: the timeline lanes now, the console strips and the stems tray
// when their slices land (app-ui.md → Studio v2).
export type LaneId = "beat" | TakeRole;

export const LANE_IDS: readonly LaneId[] = ["beat", "main", "double", "adlib"];

export interface LaneMix {
  readonly muted: readonly LaneId[];
  readonly soloed: readonly LaneId[];
}

export const EMPTY_LANE_MIX: LaneMix = { muted: [], soloed: [] };

function toggled(lanes: readonly LaneId[], lane: LaneId): LaneId[] {
  return lanes.includes(lane) ? lanes.filter((item) => item !== lane) : [...lanes, lane];
}

export function toggleMute(mix: LaneMix, lane: LaneId): LaneMix {
  return { ...mix, muted: toggled(mix.muted, lane) };
}

export function toggleSolo(mix: LaneMix, lane: LaneId): LaneMix {
  return { ...mix, soloed: toggled(mix.soloed, lane) };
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
}

export const LaneMixContext = createContext<LaneMixValue | null>(null);

export function useLaneMix(): LaneMixValue {
  const value = use(LaneMixContext);
  if (value === null) {
    throw new Error("useLaneMix needs the studio's session provider above it.");
  }
  return value;
}
