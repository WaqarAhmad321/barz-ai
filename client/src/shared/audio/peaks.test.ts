import { describe, expect, it } from "vitest";
import { peaksDocument, peaksDurationSeconds, resamplePeaks } from "./peaks";
import { barCount, secondsAtOffset, seekTarget, stepSeconds } from "./waveform-geometry";

describe("peaks", () => {
  it("parses the audio service's peaks file", () => {
    const parsed = peaksDocument.parse({
      version: 1,
      peaks_per_second: 100,
      duration_ms: 20,
      data: [0.1, 0.9],
    });
    expect(parsed.data).toEqual([0.1, 0.9]);
    // The service writes the exact length (frames / rate) to the microsecond.
    const fractional = peaksDocument.parse({
      version: 1,
      peaks_per_second: 100,
      duration_ms: 8000.023,
      data: [0.1],
    });
    expect(peaksDurationSeconds(fractional)).toBeCloseTo(8.000023, 6);
    expect(() =>
      peaksDocument.parse({ version: 1, peaks_per_second: 100, duration_ms: 20, data: [1.5] }),
    ).toThrow();
  });

  it("keeps the loudest value of each bucket when zooming out", () => {
    expect(resamplePeaks([0.1, 0.8, 0.3, 0.2, 0.5, 0.4], 3)).toEqual([0.8, 0.3, 0.5]);
    expect(resamplePeaks([0.1, 0.8], 4)).toEqual([0.1, 0.1, 0.8, 0.8]);
    expect(resamplePeaks([], 4)).toEqual([]);
  });

  it("fits bars of 2px with 1px gaps", () => {
    expect(barCount(299)).toBe(100);
    expect(barCount(0)).toBe(0);
  });

  it("maps clicks and keys to seek targets", () => {
    expect(secondsAtOffset(50, 200, 120)).toBe(30);
    expect(secondsAtOffset(-5, 200, 120)).toBe(0);
    expect(stepSeconds(120)).toBe(0.5);
    expect(stepSeconds(null)).toBe(1);
    expect(seekTarget("ArrowRight", 10, 60, 0.5)).toBe(10.5);
    expect(seekTarget("PageDown", 3, 60, 0.5)).toBe(0);
    expect(seekTarget("End", 3, 60, 0.5)).toBe(60);
  });
});
