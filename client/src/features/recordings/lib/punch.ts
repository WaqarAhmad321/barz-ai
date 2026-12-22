import type { Grid } from "./cues";

const MS_PER_SECOND = 1000;
const DEFAULT_BAR_MS = 2000;
// The audio service turns down a shorter take.
const TAKE_MIN_MS = 3000;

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

// The fewest bars that make a take the server accepts: two at 90 BPM, one at 80 or slower.
export function fewestBars(grid: Grid): number {
  return Math.ceil(TAKE_MIN_MS / barLengthMs(grid.downbeats_ms));
}

// How far a range can go in this song.
export interface RangeLimits {
  readonly measures: number;
  readonly fewest: number;
}

export function lastFrom({ measures, fewest }: RangeLimits): number {
  return Math.max(1, measures - fewest + 1);
}

// A remembered range may be from a longer or a slower song: it is moved inside this one.
export function clampRange(range: PunchRange, limits: RangeLimits): PunchRange {
  const from = Math.min(Math.max(1, range.from), lastFrom(limits));
  return {
    from,
    to: Math.min(Math.max(from + limits.fewest - 1, range.to), limits.measures),
  };
}

// Moves the range so it starts on `from`, as long as before where the song allows it.
export function moveRange(range: PunchRange, from: number, limits: RangeLimits): PunchRange {
  return clampRange({ from, to: from + range.to - range.from }, limits);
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

// A pass of the loop, or a punched take, in samples of the captured audio.
export interface PassCut {
  readonly from: number;
  readonly to: number;
}

// Cuts a capture that began at the punch-in point into its passes. The voice reaches the capture
// one round trip late, so every cut is that much later. The pass that was running when the artist
// stopped is kept when it is the only one or long enough for the server.
export function cutPasses(input: {
  readonly samples: number;
  readonly sample_rate: number;
  readonly latency_ms: number;
  readonly pass_ms: number;
}): PassCut[] {
  const toSamples = (ms: number) => Math.round((ms / MS_PER_SECOND) * input.sample_rate);
  const cuts: PassCut[] = [];
  for (let pass = 0; ; pass += 1) {
    const from = toSamples(input.latency_ms + pass * input.pass_ms);
    const to = Math.min(input.samples, toSamples(input.latency_ms + (pass + 1) * input.pass_ms));
    const wanted = pass === 0 ? 1 : toSamples(TAKE_MIN_MS);
    if (to - from < wanted) {
      return cuts;
    }
    cuts.push({ from, to });
  }
}

export function rangeText(range: PunchRange): string {
  return range.from === range.to
    ? `bar ${String(range.from)}`
    : `bars ${String(range.from)}–${String(range.to)}`;
}
