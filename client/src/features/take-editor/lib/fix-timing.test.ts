import { describe, expect, it } from "vitest";
import { createEdit, deleteRegion, inTimeOrder, movedBy, splitRegion } from "./edit-model";
import { fixableBars, fixTiming, offBeatBars } from "./fix-timing";
import { summarize } from "./wave-summary";

const MS = 48;
const SECOND = 48_000;

function bar(measure: number, start_ms: number, end_ms: number) {
  return {
    ref: `measure-${String(measure)}`,
    occurrence: 1,
    measure,
    start_ms,
    end_ms,
    subdivision: "straight" as const,
    grid_step_ms: 150,
    mean_rel_ms: 0,
    spread_ms: 5,
    drift_ms_per_beat: 0,
    bar_class: "in_pocket" as const,
    confident_words: 3,
    written: null,
    delivered: 6,
    rate_per_s: 6,
    syllable_flag: false,
    mid_bar_breaths: 0,
  };
}

function words(measure: number, deviation: number) {
  return [0, 1, 2].map((index) => ({
    bar_ref: `measure-${String(measure)}`,
    occurrence: 1,
    index,
    timing_point_ms: 0,
    beat_time_ms: 0,
    timing_source: "vowel_onset" as const,
    deviation_ms: deviation + index - 1,
    confidence: 1,
    clarity_flags: [],
    clarity_ratio_db: null,
    pronunciation: null,
  }));
}

const analysis = {
  bars: [bar(1, 0, 1800), bar(2, 2200, 3800), bar(3, 4200, 5900)],
  words: [...words(1, 4), ...words(2, 60), ...words(3, -10)],
  summary: {
    pocket_ms: 5,
    pocket_label: null,
    tightness_ms: 20,
    on_grid_pct: 60,
    tolerance_ms: 15,
    delivered_rate: 6,
    confident_words: 9,
    suggested_nudge_ms: null,
    nudge_reason: null,
  },
};

// A steady voice that rests for 40 ms around 2.1 s and 3.9 s.
function voice() {
  const samples = new Float32Array(6 * SECOND).fill(0.5);
  samples.fill(0, 2080 * MS, 2120 * MS);
  samples.fill(0, 3880 * MS, 3920 * MS);
  return summarize(samples);
}

describe("fix timing", () => {
  const bars = offBeatBars(analysis, voice(), 6 * SECOND);
  const edit = createEdit({ start: SECOND, length: 6 * SECOND }, { start: 0, end: 20 * SECOND });

  it("finds only the bar that is clearly off, cut in the quiet around it", () => {
    expect(bars).toHaveLength(1);
    expect(bars[0]?.shift).toBe(-60 * MS);
    expect((bars[0]?.source_start ?? 0) / MS).toBeGreaterThanOrEqual(2080);
    expect((bars[0]?.source_start ?? 0) / MS).toBeLessThanOrEqual(2120);
    expect((bars[0]?.source_end ?? 0) / MS).toBeGreaterThanOrEqual(3880);
    expect((bars[0]?.source_end ?? 0) / MS).toBeLessThanOrEqual(3920);
  });

  it("offers nothing without a tolerance, which a take without timing has none of", () => {
    const untimed = { ...analysis, summary: { ...analysis.summary, tolerance_ms: null } };
    expect(offBeatBars(untimed, voice(), 6 * SECOND)).toEqual([]);
  });

  it("moves the bar onto the grid as an ordinary region and leaves the rest", () => {
    const fixed = fixTiming(edit, bars);
    expect(inTimeOrder(fixed).map((region) => movedBy(fixed, region) / MS)).toEqual([0, -60, 0]);
    expect(fixableBars(fixed, bars)).toEqual([]);
    expect(fixTiming(fixed, bars)).toBe(fixed);
  });

  it("leaves a bar the artist deleted alone", () => {
    const first = splitRegion(edit, 1, SECOND + 2000 * MS);
    const deleted = first === null ? edit : deleteRegion(first.edit, first.right_id);
    expect(fixableBars(deleted, bars)).toEqual([]);
  });
});
