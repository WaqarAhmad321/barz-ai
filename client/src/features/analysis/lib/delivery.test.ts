import { describe, expect, it } from "vitest";
import { barNote, offsetOf, rowSpan, staleNote, type PerformedBar } from "./delivery";
import { tickTone } from "@/shared/studio/tick-tone";

const bar: PerformedBar = {
  ref: "verse-bar-1",
  occurrence: 1,
  measure: 3,
  start_ms: 1000,
  end_ms: 2900,
  subdivision: "straight",
  grid_step_ms: 166,
  mean_rel_ms: -80,
  spread_ms: 20,
  drift_ms_per_beat: -12,
  bar_class: "rushed",
  confident_words: 6,
  written: 10,
  delivered: 14,
  rate_per_s: 5,
  syllable_flag: true,
  mid_bar_breaths: 0,
};

describe("bar notes", () => {
  it("says how the bar sat, then drift and syllables", () => {
    expect(barNote(bar)).toBe(
      "Rushed, about 80 ms early. Gets earlier through the bar. Delivered 14 syllables against 10 written.",
    );
  });

  it("keeps a steady bar in the pocket short", () => {
    expect(
      barNote({ ...bar, bar_class: "in_pocket", drift_ms_per_beat: 2, syllable_flag: false }),
    ).toBe("In the pocket.");
  });

  it("never calls a drifting bar late and early at once", () => {
    const steady = { ...bar, syllable_flag: false };
    expect(barNote({ ...steady, bar_class: "late", mean_rel_ms: -18, drift_ms_per_beat: 30 })).toBe(
      "Starts early and ends late.",
    );
    expect(barNote({ ...steady, bar_class: "rushed", mean_rel_ms: 18 })).toBe(
      "Starts late and ends early.",
    );
    expect(barNote({ ...steady, bar_class: "late", mean_rel_ms: 3, drift_ms_per_beat: 30 })).toBe(
      "Slides late by the end of the bar.",
    );
    expect(barNote({ ...steady, bar_class: "rushed", mean_rel_ms: -5 })).toBe(
      "Rushes ahead by the end of the bar.",
    );
    expect(barNote({ ...steady, bar_class: "late", mean_rel_ms: 60, drift_ms_per_beat: 0 })).toBe(
      "Late by about 60 ms.",
    );
  });

  it("explains an untimed bar", () => {
    expect(
      barNote({ ...bar, bar_class: "unknown", mean_rel_ms: null, drift_ms_per_beat: null }),
    ).toMatch(/^Too few clear words/);
  });
});

describe("word ticks", () => {
  it("judges a word against the take's pocket, not the grid", () => {
    expect(tickTone({ deviation_ms: 40 }, 30, 25)).toBe("on");
    expect(tickTone({ deviation_ms: -10 }, 30, 25)).toBe("early");
    expect(tickTone({ deviation_ms: 70 }, 30, 25)).toBe("late");
    expect(tickTone({ deviation_ms: null }, 30, 25)).toBe("unknown");
  });
});

describe("row spans", () => {
  const beats = [0, 500, 1000, 1500, 2000, 2500, 3000, 3500];

  it("runs from the beat before the bar to the beat after, in beat time", () => {
    const span = rowSpan(bar, 400, beats);
    expect(span.startMs).toBe(1000);
    expect(span.endMs).toBe(3500);
    expect(span.beatLines).toEqual([1000, 1500, 2000, 2500, 3000, 3500]);
    expect(span.stepLines).toHaveLength(15);
    expect(span.beatMs).toBe(500);
  });

  it("falls back to the bar's own time without a grid", () => {
    expect(rowSpan(bar, 0, [])).toMatchObject({ startMs: 1000, endMs: 2900, beatLines: [] });
  });

  it("reads the take offset from a placed word", () => {
    expect(offsetOf([])).toBe(0);
  });
});

describe("stale notes", () => {
  it("names every change", () => {
    expect(staleNote(["offset_changed", "grid_changed"])).toBe(
      "Updating because the take was nudged and the beat's grid changed.",
    );
    expect(staleNote([])).toBeNull();
  });
});
