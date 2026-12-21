import { describe, expect, it } from "vitest";
import { flowMetrics, foldToRapTempo, median, sixteenthOffsetMs } from "./flow.js";

// 100 BPM: a 600 ms beat, so sixteenths fall every 150 ms from each beat.
const PERIOD_MS = 600;
const GRID = [1000, 1600, 2200, 2800];

describe("sixteenthOffsetMs", () => {
  it("measures against the nearest sixteenth inside the grid, signed", () => {
    expect(sixteenthOffsetMs(1010, GRID, PERIOD_MS)).toBe(10);
    expect(sixteenthOffsetMs(1295, GRID, PERIOD_MS)).toBe(-5);
    expect(sixteenthOffsetMs(1600, GRID, PERIOD_MS)).toBe(0);
  });

  it("splits an uneven beat interval into its own four sixteenths", () => {
    expect(sixteenthOffsetMs(600, [0, 500, 1100], 500)).toBe(-50);
  });

  it("extends the grid at the tempo's period before and after it", () => {
    expect(sixteenthOffsetMs(2950, GRID, PERIOD_MS)).toBe(0);
    expect(sixteenthOffsetMs(390, GRID, PERIOD_MS)).toBe(-10);
  });

  it("uses a grid from zero when there are no beats", () => {
    expect(sixteenthOffsetMs(160, [], PERIOD_MS)).toBe(10);
  });
});

describe("median", () => {
  it("takes the middle value, or the mean of the two middle ones", () => {
    expect(median([3, 1, 2])).toBe(2);
    expect(median([4, 1, 2, 3])).toBe(2.5);
    expect(median([])).toBeNull();
  });
});

describe("flowMetrics", () => {
  it("gives syllables per beat over the active span, the pocket and the tightness", () => {
    const metrics = flowMetrics({
      bpm: 100,
      beats_ms: GRID,
      onsets_ms: [1010, 1160, 1295, 1620, 2950],
      active_spans: [{ start_ms: 1000, end_ms: 3000 }],
    });
    // Offsets 10, 10, −5, 20, 0: pocket 10 ms behind; spreads 0, 0, 15, 10, 10.
    expect(metrics).toEqual({
      syllable_count: 5,
      syllables_per_beat: 1.5,
      pocket_ms: 10,
      tightness_ms: 10,
    });
  });

  it("adds the active spans and ignores reversed ones", () => {
    const metrics = flowMetrics({
      bpm: 100,
      beats_ms: GRID,
      onsets_ms: [1000, 1150, 1300],
      active_spans: [
        { start_ms: 1000, end_ms: 1600 },
        { start_ms: 2200, end_ms: 2800 },
        { start_ms: 3000, end_ms: 2900 },
      ],
    });
    expect(metrics.syllables_per_beat).toBe(1.5);
    expect(metrics.pocket_ms).toBe(0);
    expect(metrics.tightness_ms).toBe(0);
  });

  it("has no pocket without syllables and no density without activity", () => {
    expect(flowMetrics({ bpm: 100, beats_ms: GRID, onsets_ms: [], active_spans: [] })).toEqual({
      syllable_count: 0,
      syllables_per_beat: null,
      pocket_ms: null,
      tightness_ms: null,
    });
  });
});

describe("foldToRapTempo", () => {
  it("halves a double-time reading and keeps every other beat", () => {
    expect(foldToRapTempo(180, [0, 333, 667, 1000, 1333])).toEqual({
      bpm: 90,
      beats_ms: [0, 667, 1333],
    });
  });

  it("leaves a rap tempo alone", () => {
    expect(foldToRapTempo(88, [0, 682, 1364])).toEqual({ bpm: 88, beats_ms: [0, 682, 1364] });
  });

  it("doubles a half-time reading and fills in the missing beats", () => {
    expect(foldToRapTempo(45, [0, 1333, 2667])).toEqual({
      bpm: 90,
      beats_ms: [0, 666.5, 1333, 2000, 2667],
    });
  });

  it("keeps a short grid it cannot halve safely", () => {
    expect(foldToRapTempo(180, [0, 333, 667])).toEqual({ bpm: 180, beats_ms: [0, 333, 667] });
  });
});
