import { describe, expect, it } from "vitest";
import { camelotCode, keyName } from "@barz/shared";
import { filtersFrom, hasFilters, toggledList, withFilter } from "./filters";
import { addTap, clampBpm, tapBpm } from "./tempo";

function tapsAt(intervals: readonly number[]): number[] {
  let taps: number[] = [];
  let now = 1000;
  taps = addTap(taps, now);
  for (const interval of intervals) {
    now += interval;
    taps = addTap(taps, now);
  }
  return taps;
}

describe("tap tempo", () => {
  it("needs four taps, then reads the median interval", () => {
    expect(tapBpm(tapsAt([500, 500]))).toBeNull();
    expect(tapBpm(tapsAt([500, 500, 500]))).toBe(120);
  });

  it("ignores a stray tap and restarts after a two-second pause", () => {
    expect(tapBpm(tapsAt([500, 500, 900, 500, 500]))).toBe(120);
    const restarted = tapsAt([500, 500, 500, 2500, 400]);
    expect(restarted).toHaveLength(2);
  });

  it("keeps BPM within 40 to 240 in hundredths", () => {
    expect(clampBpm(300)).toBe(240);
    expect(clampBpm(20)).toBe(40);
    expect(clampBpm(92.456)).toBe(92.46);
  });
});

describe("library filters", () => {
  it("reads only known, non-empty filters from the address", () => {
    const search = new URLSearchParams("q=night&bpm_min=&mode=minor&junk=1");
    expect(filtersFrom(search)).toEqual({ q: "night", mode: "minor" });
    expect(hasFilters({ sort: "bpm" })).toBe(false);
    expect(hasFilters({ q: "x" })).toBe(true);
  });

  it("sets, clears and toggles list filters", () => {
    const search = withFilter(new URLSearchParams(), "moods", "dark");
    expect(search.get("moods")).toBe("dark");
    expect(toggledList("dark,chill", "dark")).toBe("chill");
    expect(toggledList("chill", "chill")).toBeNull();
    expect(withFilter(search, "moods", null).has("moods")).toBe(false);
  });
});

describe("key names", () => {
  it("names keys and their Camelot codes", () => {
    expect(keyName({ pitch_class: 9, mode: "minor" })).toBe("A minor");
    expect(camelotCode({ pitch_class: 9, mode: "minor" })).toBe("8A");
    expect(camelotCode({ pitch_class: 0, mode: "major" })).toBe("8B");
    expect(camelotCode({ pitch_class: 7, mode: "major" })).toBe("9B");
  });
});
