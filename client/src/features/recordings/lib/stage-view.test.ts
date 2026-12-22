import { describe, expect, it } from "vitest";
import { levelBetween, stageStart } from "./stage-view";

describe("stageStart", () => {
  it("holds the start of the song until the playhead reaches the middle, then scrolls", () => {
    expect(stageStart(0, 10, 0, false)).toBe(-0.25);
    expect(stageStart(4, 10, 0, false)).toBe(-0.25);
    expect(stageStart(20, 10, 0, false)).toBe(15);
  });

  it("makes room for a take that starts in the count-in", () => {
    expect(stageStart(-2, 10, -2, false)).toBe(-2.25);
  });

  it("turns pages instead of scrolling with reduced motion", () => {
    expect(stageStart(4, 10, 0, true)).toBe(-0.25);
    expect(stageStart(9.7, 10, 0, true)).toBe(-0.25);
    expect(stageStart(9.8, 10, 0, true)).toBe(9.75);
  });
});

describe("levelBetween", () => {
  const track = { data: [0, 1, 0.2, 0], peaks_per_second: 2, start_seconds: 1 };

  it("reads the loudest peak between two transport times", () => {
    expect(levelBetween(track, 1, 2)).toBe(1);
    expect(levelBetween(track, 2.5, 3)).toBe(0);
  });

  it("is null before the take starts and after it ends", () => {
    expect(levelBetween(track, 0, 0.5)).toBeNull();
    expect(levelBetween(track, 3, 3.5)).toBeNull();
  });
});
