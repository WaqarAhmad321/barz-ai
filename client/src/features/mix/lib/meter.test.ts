import { describe, expect, it } from "vitest";
import { METER_FLOOR_DB, fallTo, meterFraction, meterText, peakDb } from "./meter";

describe("meter", () => {
  it("reads the sample peak in dBFS", () => {
    expect(peakDb([0, 0.5, -1])).toBeCloseTo(0, 6);
    expect(peakDb([0.1, -0.05])).toBeCloseTo(-20, 6);
    expect(peakDb([0, 0])).toBe(METER_FLOOR_DB);
    expect(peakDb([0.000_001])).toBe(METER_FLOOR_DB);
  });

  it("scales the floor to empty and 0 dB to full", () => {
    expect(meterFraction(METER_FLOOR_DB)).toBe(0);
    expect(meterFraction(-30)).toBe(0.5);
    expect(meterFraction(0)).toBe(1);
    expect(meterFraction(3)).toBe(1);
    expect(meterFraction(-90)).toBe(0);
  });

  it("jumps up to a peak and falls back at a steady rate", () => {
    expect(fallTo(-30, -10, 0.1)).toBe(-10);
    expect(fallTo(-10, -40, 0.5)).toBe(-22);
    expect(fallTo(-58, -70, 1)).toBe(METER_FLOOR_DB);
  });

  it("writes the level for the readout", () => {
    expect(meterText(-12.34)).toBe("−12.3");
    expect(meterText(METER_FLOOR_DB)).toBe("−∞");
  });
});
