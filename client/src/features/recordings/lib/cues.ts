import { writeClicks } from "@/shared/audio/click";

const BEATS_PER_MEASURE = 4;
const MS_PER_SECOND = 1000;

export interface Grid {
  readonly beats_ms: readonly number[];
  readonly downbeats_ms: readonly number[];
}

function beatPeriodMs(grid: Grid): number {
  const gaps = grid.beats_ms.slice(1).map((beat, index) => beat - (grid.beats_ms[index] ?? beat));
  const sorted = gaps.sort((a, b) => a - b);
  return sorted[Math.floor(sorted.length / 2)] ?? 500;
}

export interface CuePlan {
  // Where in the cue buffer the beat starts playing (after the count-in), in ms.
  readonly countInMs: number;
  readonly clicksMs: readonly number[];
  readonly accentsMs: readonly number[];
}

// The count-in beats before the start measure, then (with the click on) every grid beat of the
// take, all in cue-buffer time, so count-in, click and beat start on one context time together.
export function planCues(
  grid: Grid,
  startMs: number,
  countInMeasures: number,
  clickOn: boolean,
): CuePlan {
  const period = beatPeriodMs(grid);
  const countInBeats = countInMeasures * BEATS_PER_MEASURE;
  const countInMs = countInBeats * period;
  const clicks: number[] = [];
  const accents: number[] = [];
  for (let beat = 0; beat < countInBeats; beat += 1) {
    clicks.push(beat * period);
    if (beat % BEATS_PER_MEASURE === 0) accents.push(beat * period);
  }
  if (clickOn) {
    const downbeats = new Set(grid.downbeats_ms.map((ms) => Math.round(ms)));
    for (const beatMs of grid.beats_ms) {
      if (beatMs >= startMs) {
        const at = countInMs + beatMs - startMs;
        clicks.push(at);
        if (downbeats.has(Math.round(beatMs))) accents.push(at);
      }
    }
  }
  return { countInMs, clicksMs: clicks, accentsMs: accents };
}

export function renderCues(samples: Float32Array, sampleRate: number, plan: CuePlan): void {
  writeClicks(samples, sampleRate, plan.clicksMs, plan.accentsMs);
}

export function cueSeconds(plan: CuePlan, takeSeconds: number): number {
  return plan.countInMs / MS_PER_SECOND + takeSeconds;
}
