import { describe, expect, it } from "vitest";
import { clampBars } from "../src/lib/bars";
import { addTap, bpmFromTaps, parseBpm, TAP_RESET_MS } from "../src/lib/tempo";

describe("J-LAND-12 bars limit", () => {
  it("keeps 4 bars and says it cut the rest", () => {
    expect(clampBars("a\nb\nc\nd\ne\nf")).toEqual({ text: "a\nb\nc\nd", cut: true });
  });

  it("keeps 400 characters", () => {
    const result = clampBars("x".repeat(600));
    expect(result.text).toHaveLength(400);
    expect(result.cut).toBe(true);
  });

  it("does not split an emoji at the limit", () => {
    const result = clampBars(`${"x".repeat(399)}🎤`);
    expect(result.text).toBe("x".repeat(399));
  });

  it("leaves text within the limits alone and normalises line breaks", () => {
    expect(clampBars("a\r\nb")).toEqual({ text: "a\nb", cut: false });
    expect(clampBars("a\nb")).toEqual({ text: "a\nb", cut: false });
  });
});

describe("tap tempo", () => {
  it("averages the last four taps", () => {
    let taps: number[] = [];
    for (const stamp of [0, 652, 1304, 1956]) taps = addTap(taps, stamp);
    expect(bpmFromTaps(taps)).toBe(92);
  });

  it("starts over after a two-second gap", () => {
    const taps = addTap([0, 500], 500 + TAP_RESET_MS + 1);
    expect(taps).toEqual([500 + TAP_RESET_MS + 1]);
    expect(bpmFromTaps(taps)).toBeNull();
  });

  it("clamps to 60-200", () => {
    expect(bpmFromTaps([0, 100])).toBe(200);
    expect(bpmFromTaps([0, 1999])).toBe(60);
  });

  it("reads a typed BPM only inside 60-200", () => {
    expect(parseBpm("92")).toBe(92);
    expect(parseBpm("59")).toBeNull();
    expect(parseBpm("201")).toBeNull();
    expect(parseBpm("9.5")).toBeNull();
    expect(parseBpm("")).toBeNull();
  });
});
