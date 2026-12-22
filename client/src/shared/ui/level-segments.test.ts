import { describe, expect, it } from "vitest";
import { holdPeak, inputLevelText, levelToSegments } from "./level-segments";
import { arcPath, clampToRange, dragValue, keyValue } from "./knob-math";

describe("levelToSegments", () => {
  it("lights ok, hot and clip zones by level", () => {
    const quiet = levelToSegments(-40, 12, -60);
    expect(quiet.filter((state) => state !== "off").every((state) => state === "ok")).toBe(true);
    const hot = levelToSegments(-6, 12, -60);
    expect(hot).toContain("hot");
    expect(hot).not.toContain("clip");
    expect(levelToSegments(0, 12, -60)).toContain("clip");
    expect(levelToSegments(-90, 12, -60).every((state) => state === "off")).toBe(true);
  });

  it("holds a peak for one second", () => {
    const held = holdPeak(null, -6, 0);
    expect(holdPeak(held, -20, 500)).toBe(held);
    expect(holdPeak(held, -20, 1500)).toEqual({ db: -20, at: 1500 });
    expect(holdPeak(held, -3, 200)).toEqual({ db: -3, at: 200 });
  });
});

describe("inputLevelText", () => {
  it("calls near silence too quiet, a usable level by its number, and clipping too loud", () => {
    expect(inputLevelText(-64)).toBe("Too quiet");
    expect(inputLevelText(Number.NEGATIVE_INFINITY)).toBe("Too quiet");
    expect(inputLevelText(-31)).toBe("Too quiet");
    expect(inputLevelText(-30)).toBe("−30 dB");
    expect(inputLevelText(-12.4)).toBe("−12 dB");
    expect(inputLevelText(-1)).toBe("Too loud");
  });
});

describe("knob maths", () => {
  const range = { min: -24, max: 24, step: 0.5 };

  it("steps and clamps values", () => {
    expect(clampToRange(3.26, range)).toBe(3.5);
    expect(clampToRange(99, range)).toBe(24);
    expect(keyValue("PageUp", 0, range)).toBe(5);
    expect(keyValue("Home", 0, range)).toBe(-24);
  });

  it("drags coarse and fine", () => {
    expect(dragValue(0, 100, false, range)).toBe(24);
    expect(dragValue(0, 100, true, range)).toBe(2.5);
  });

  it("draws no arc at zero", () => {
    expect(arcPath(20, 20, 17, 0)).toBe("");
    expect(arcPath(20, 20, 17, 1)).toMatch(/^M .* A 17 17 0 1 1 /);
  });
});
