import { describe, expect, it } from "vitest";
import { LIVE_PEAKS_PER_SECOND, LivePeaks, liveTakeSeconds } from "./live-take";

describe("LivePeaks", () => {
  it("keeps one peak per bucket across chunk edges, as an absolute level capped at 1", () => {
    const rate = LIVE_PEAKS_PER_SECOND * 4;
    const peaks = new LivePeaks(rate);
    peaks.push(Float32Array.from([0.1, -0.5, 0.2]));
    expect(peaks.peaks()).toEqual([]);
    peaks.push(Float32Array.from([0.3, 0, 0, -1.5, 0, 0.2]));
    expect(peaks.peaks()).toEqual([0.5, 1]);
  });

  it("gives the take's length from its peaks", () => {
    expect(
      liveTakeSeconds({ role: "main", start_seconds: 0, peaks: [0, 0, 0, 0], state: "review" }),
    ).toBeCloseTo(4 / LIVE_PEAKS_PER_SECOND);
  });
});
