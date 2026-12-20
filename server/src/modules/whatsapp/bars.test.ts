import { describe, expect, it } from "vitest";
import { BAR_TEXT_MAX, POCKET_BARS_MAX } from "@barz/shared";
import { parseChoice, pocketBars, splitBars } from "./bars.js";

describe("splitBars", () => {
  it("splits on line breaks and slashes, not between digits", () => {
    expect(splitBars("ek / do\r\n\n teen/char \n24/7 grind")).toEqual([
      "ek",
      "do",
      "teen",
      "char",
      "24/7 grind",
    ]);
    expect(splitBars("  \n / ")).toEqual([]);
  });
});

describe("pocketBars", () => {
  it("cleans, cuts each bar to the draft limit and keeps 16", () => {
    const many = Array.from({ length: POCKET_BARS_MAX + 2 }, (_, i) => `bar ${String(i)}`);
    const { bars, cut } = pocketBars(["‮ulta​", "x".repeat(BAR_TEXT_MAX + 5), "  ", ...many]);
    expect(cut).toBe(true);
    expect(bars).toHaveLength(POCKET_BARS_MAX);
    expect(bars[0]).toBe("ulta");
    expect(bars[1]).toHaveLength(BAR_TEXT_MAX);
    expect(pocketBars(["one", "two"])).toEqual({ bars: ["one", "two"], cut: false });
    expect(pocketBars([])).toEqual({ bars: [], cut: false });
  });
});

describe("parseChoice", () => {
  it("reads a listed number and nothing else", () => {
    expect(parseChoice("2", 3)).toBe(2);
    expect(parseChoice(" 3. ", 3)).toBe(3);
    expect(parseChoice("1)", 3)).toBe(1);
    expect(parseChoice("4", 3)).toBeNull();
    expect(parseChoice("0", 3)).toBeNull();
    expect(parseChoice("2 wala", 3)).toBeNull();
    expect(parseChoice("dusra", 3)).toBeNull();
  });
});
