import type { Grid } from "./cues";

const MS_PER_SECOND = 1000;
const DEFAULT_BAR_MS = 2000;

export const PRE_ROLL_BARS = [0, 1, 2] as const;

// Bars counted from 1, both ends included: 5 to 8 records four bars.
export interface PunchRange {
  readonly from: number;
  readonly to: number;
}

export interface PunchPlan {
  // Where the beat starts playing: the first pre-roll bar the beat has.
  readonly start_ms: number;
  // Pre-roll bars before bar 1, where there is no beat to play: clicks only.
  readonly count_in_measures: number;
  readonly in_ms: number;
  readonly out_ms: number;
}

function barLengthMs(downbeats: readonly number[]): number {
  const gaps = downbeats.slice(1).map((downbeat, index) => downbeat - (downbeats[index] ?? 0));
  const sorted = gaps.sort((a, b) => a - b);
  return sorted[Math.floor(sorted.length / 2)] ?? DEFAULT_BAR_MS;
}

// The bar's downbeat; past the last one the grid goes on at the beat's usual bar length.
export function barStartMs(grid: Grid, bar: number): number {
  const known = grid.downbeats_ms[bar - 1];
  if (known !== undefined) {
    return known;
  }
  const last = grid.downbeats_ms.at(-1) ?? 0;
  return last + (bar - Math.max(1, grid.downbeats_ms.length)) * barLengthMs(grid.downbeats_ms);
}

// A remembered range may be from a longer song: it is moved inside this one.
export function clampRange(range: PunchRange, measures: number): PunchRange {
  const from = Math.min(Math.max(1, range.from), measures);
  return { from, to: Math.min(Math.max(from, range.to), measures) };
}

// Moves the range so it starts on `from`, as long as before where the song allows it.
export function moveRange(range: PunchRange, from: number, measures: number): PunchRange {
  return clampRange({ from, to: from + range.to - range.from }, measures);
}

export function planPunch(
  grid: Grid,
  range: PunchRange,
  preRollBars: number,
  beatSeconds: number,
): PunchPlan {
  const playable = Math.min(preRollBars, range.from - 1);
  return {
    start_ms: barStartMs(grid, range.from - playable),
    count_in_measures: preRollBars - playable,
    in_ms: barStartMs(grid, range.from),
    out_ms: Math.min(barStartMs(grid, range.to + 1), beatSeconds * MS_PER_SECOND),
  };
}

export function rangeText(range: PunchRange): string {
  return range.from === range.to
    ? `bar ${String(range.from)}`
    : `bars ${String(range.from)}–${String(range.to)}`;
}
