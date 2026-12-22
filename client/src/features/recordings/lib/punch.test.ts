import { describe, expect, it } from "vitest";
import { clipToWindow } from "./capture-math";
import { barStartMs, clampRange, moveRange, planPunch, rangeText } from "./punch";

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
  it("goes on past the last downbeat at the usual bar length", () => {
    expect(barStartMs(grid, 9)).toBe(100 + 8 * BAR_MS);
  });

  it("fits a remembered range into a shorter song", () => {
    expect(clampRange({ from: 20, to: 24 }, 8)).toEqual({ from: 8, to: 8 });
    expect(clampRange({ from: 5, to: 3 }, 8)).toEqual({ from: 5, to: 5 });
  });

  it("moves with its length", () => {
    expect(moveRange({ from: 1, to: 4 }, 3, 8)).toEqual({ from: 3, to: 6 });
    expect(moveRange({ from: 1, to: 4 }, 7, 8)).toEqual({ from: 7, to: 8 });
  });

  it("is said in bars", () => {
    expect(rangeText({ from: 5, to: 8 })).toBe("bars 5–8");
    expect(rangeText({ from: 5, to: 5 })).toBe("bar 5");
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
