import { describe, expect, it } from "vitest";
import { sampleAnalysis } from "../../../../test/take-analysis-sample";
import { summaryInsight, takeInsight } from "./take-insight";

const steady = {
  ...sampleAnalysis,
  bars: sampleAnalysis.bars.map((bar) => ({ ...bar, bar_class: "in_pocket" as const })),
};

describe("takeInsight", () => {
  it("names the bar furthest off the take's pocket, with its words", () => {
    const insight = takeInsight(sampleAnalysis);
    expect(insight.text).toBe("Bar 2 lands about 80 ms early");
    expect(insight.ticks).toHaveLength(
      sampleAnalysis.words.filter((word) => word.bar_ref === "verse-bar-02").length,
    );
  });

  it("says how well a steady double matches the main", () => {
    const double_sync = {
      available: true,
      reason: null,
      median_abs_ms: 14,
      within_30ms_pct: 82.4,
      loose_bar_refs: [],
    };
    expect(takeInsight({ ...steady, double_sync }).text).toBe(
      "82% of words within 30 ms of the main",
    );
  });

  it("points at a breath inside a bar", () => {
    const bars = steady.bars.map((bar, index) => ({ ...bar, mid_bar_breaths: index }));
    expect(takeInsight({ ...steady, bars }).text).toBe("Breath in the middle of bar 2");
  });

  it("falls back to how the whole take sits", () => {
    expect(takeInsight(steady)).toEqual({ text: "Sits 12 ms late, tight to 18 ms", ticks: [] });
  });
});

describe("summaryInsight", () => {
  it("says so when the timing couldn't be read", () => {
    expect(summaryInsight({ pocket_ms: null, tightness_ms: null })).toBe(
      "Analysed. Not enough clear timing to call.",
    );
  });

  it("reads early, late and on the beat", () => {
    expect(summaryInsight({ pocket_ms: -9.6, tightness_ms: null })).toBe("Sits 10 ms early");
    expect(summaryInsight({ pocket_ms: 0.2, tightness_ms: 20 })).toBe(
      "Sits on the beat, tight to 20 ms",
    );
  });
});
