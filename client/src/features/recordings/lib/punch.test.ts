import { describe, expect, it } from "vitest";
import { clipToWindow } from "./capture-math";
import {
  barStartMs,
  clampRange,
  cutPasses,
  fewestBars,
  moveRange,
  planPunch,
  rangeText,
} from "./punch";

const BAR_MS = 2000;
const grid = {
  beats_ms: Array.from({ length: 32 }, (_, index) => 100 + index * 500),
  downbeats_ms: Array.from({ length: 8 }, (_, index) => 100 + index * BAR_MS),
};

describe("planPunch", () => {
  it("plays the pre-roll bars before the punch point and stops after the last bar", () => {
    expect(planPunch(grid, { from: 5, to: 6 }, 2, 60)).toEqual({
      start_ms: 100 + 2 * BAR_MS,
      count_in_measures: 0,
      in_ms: 100 + 4 * BAR_MS,
      out_ms: 100 + 6 * BAR_MS,
    });
  });

  it("clicks the pre-roll bars that fall before bar 1", () => {
    expect(planPunch(grid, { from: 2, to: 2 }, 2, 60)).toMatchObject({
      start_ms: 100,
      count_in_measures: 1,
      in_ms: 100 + BAR_MS,
    });
    expect(planPunch(grid, { from: 1, to: 1 }, 0, 60)).toMatchObject({
      start_ms: 100,
      count_in_measures: 0,
      in_ms: 100,
    });
  });

  it("never records past the end of the beat", () => {
    expect(planPunch(grid, { from: 8, to: 8 }, 1, 15).out_ms).toBe(15_000);
  });
});

describe("the punch range", () => {
  // Bars of two seconds: one is too short for a take.
  const limits = { measures: 8, fewest: fewestBars(grid) };

  it("is never shorter than a take can be", () => {
    expect(limits.fewest).toBe(2);
    expect(fewestBars({ beats_ms: [], downbeats_ms: [0, 3000, 6000] })).toBe(1);
  });

  it("goes on past the last downbeat at the usual bar length", () => {
    expect(barStartMs(grid, 9)).toBe(100 + 8 * BAR_MS);
  });

  it("fits a remembered range into a shorter song", () => {
    expect(clampRange({ from: 20, to: 24 }, limits)).toEqual({ from: 7, to: 8 });
    expect(clampRange({ from: 5, to: 5 }, limits)).toEqual({ from: 5, to: 6 });
  });

  it("moves with its length", () => {
    expect(moveRange({ from: 1, to: 4 }, 3, limits)).toEqual({ from: 3, to: 6 });
    expect(moveRange({ from: 1, to: 4 }, 7, limits)).toEqual({ from: 7, to: 8 });
  });

  it("is said in bars", () => {
    expect(rangeText({ from: 5, to: 8 })).toBe("bars 5–8");
    expect(rangeText({ from: 5, to: 5 })).toBe("bar 5");
  });
});

describe("cutPasses", () => {
  const capture = { sample_rate: 1000, latency_ms: 50, pass_ms: 4000 };

  it("cuts one punched take exactly as long as its bars, one round trip late", () => {
    expect(cutPasses({ ...capture, samples: 4080 })).toEqual([{ from: 50, to: 4050 }]);
  });

  it("gives each pass of a loop its own cut", () => {
    expect(cutPasses({ ...capture, samples: 8900 })).toEqual([
      { from: 50, to: 4050 },
      { from: 4050, to: 8050 },
    ]);
  });

  it("keeps an unfinished pass of 3 seconds or more, and any first pass", () => {
    expect(cutPasses({ ...capture, samples: 7100 })).toEqual([
      { from: 50, to: 4050 },
      { from: 4050, to: 7100 },
    ]);
    expect(cutPasses({ ...capture, samples: 600 })).toEqual([{ from: 50, to: 600 }]);
    expect(cutPasses({ ...capture, samples: 30 })).toEqual([]);
  });
});

describe("clipToWindow", () => {
  const block = (frame: number) => ({ frame, channels: [Float32Array.from([0, 1, 2, 3])] });
  const window = { from: 102, to: 106 };

  it("keeps exactly the frames between the points", () => {
    expect(clipToWindow(block(96), window)).toBeNull();
    expect(clipToWindow(block(100), window)).toEqual({
      frame: 102,
      channels: [Float32Array.from([2, 3])],
    });
    expect(clipToWindow(block(104), window)).toEqual({
      frame: 104,
      channels: [Float32Array.from([0, 1])],
    });
    expect(clipToWindow(block(106), window)).toBeNull();
  });
});
