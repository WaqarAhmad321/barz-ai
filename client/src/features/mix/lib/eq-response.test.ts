import { describe, expect, it } from "vitest";
import {
  butterworthHighPass,
  compressorOutputDb,
  highShelfBiquad,
  logFrequencies,
  peakingBiquad,
  responseDb,
} from "./eq-response";

describe("eq response", () => {
  it("reads a +6 dB peak at 1 kHz as +6 dB there and about 0 dB far away", () => {
    const peak = [peakingBiquad(1000, 6, 1)];
    expect(responseDb(peak, 1000)).toBeCloseTo(6, 3);
    expect(Math.abs(responseDb(peak, 30))).toBeLessThan(0.1);
    expect(Math.abs(responseDb(peak, 18_000))).toBeLessThan(0.1);
  });

  it("adds bands in dB", () => {
    const bands = [peakingBiquad(300, -4, 2), peakingBiquad(4000, 3, 1)];
    expect(responseDb(bands, 300)).toBeCloseTo(-4, 1);
    expect(responseDb(bands, 4000)).toBeCloseTo(3, 1);
  });

  it("lifts everything above a high shelf by its gain and leaves the lows", () => {
    const shelf = [highShelfBiquad(10_000, 4, Math.SQRT1_2)];
    expect(responseDb(shelf, 18_000)).toBeCloseTo(4, 0);
    expect(responseDb(shelf, 10_000)).toBeCloseTo(2, 1);
    expect(Math.abs(responseDb(shelf, 200))).toBeLessThan(0.05);
  });

  it("cuts 24 dB per octave below a 4th-order high-pass", () => {
    const highPass = butterworthHighPass(100);
    expect(responseDb(highPass, 100)).toBeCloseTo(-3, 1);
    expect(responseDb(highPass, 25)).toBeLessThan(-46);
    expect(Math.abs(responseDb(highPass, 2000))).toBeLessThan(0.01);
  });

  it("spaces frequencies on a log axis", () => {
    const [first, middle, last] = [0, 1, 2].map((index) => logFrequencies(3, 20, 20_000)[index]);
    expect(first).toBeCloseTo(20);
    expect(middle).toBeCloseTo(632.46, 1);
    expect(last).toBeCloseTo(20_000);
  });
});

describe("compressor transfer", () => {
  it("passes below the threshold and divides the excess by the ratio above it", () => {
    const steps = [{ thresholdDb: -20, ratio: 4 }];
    expect(compressorOutputDb(-30, steps)).toBe(-30);
    expect(compressorOutputDb(0, steps)).toBe(-15);
  });

  it("runs compressors in series", () => {
    const steps = [
      { thresholdDb: -10, ratio: 2 },
      { thresholdDb: -20, ratio: 2 },
    ];
    expect(compressorOutputDb(0, steps)).toBe(-12.5);
  });
});
