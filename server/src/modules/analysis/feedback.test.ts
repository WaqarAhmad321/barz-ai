import { describe, expect, it } from "vitest";
import { barFixture, takeAnalysisFixture } from "../../../test/support/take-analysis.js";
import { buildFeedbackDigest, keepKnownBars } from "./feedback.js";

const DIGEST_BYTES_MAX = 24 * 1024;

const analysis = takeAnalysisFixture({
  bars: [
    barFixture("verse-bar-01", { measure: 1 }),
    barFixture("verse-bar-02", { measure: 2, bar_class: "rushed", mean_rel_ms: -80 }),
  ],
});

describe("feedback digest", () => {
  it("gives the facts, the metric notes and each bar with its lyric", () => {
    const digest = buildFeedbackDigest(
      analysis,
      { role: "main", source: "recorded" },
      {
        sections: [
          {
            id: "verse-0001",
            type: "verse",
            label: "",
            bars: [{ id: "verse-bar-02", text: "Haar ke <baad> hi jeet" }],
          },
        ],
      },
    );
    expect(digest).toContain("Role: main. Source: recorded.");
    expect(digest).toContain("Pocket: Median deviation of words from the grid.");
    expect(digest).toContain(
      "ref=verse-bar-02 occurrence=1; measure 2; class rushed; average -80 ms from pocket",
    );
    expect(digest).toContain('lyric "Haar ke ‹baad› hi jeet"');
    expect(digest).not.toMatch(/data_file|storage|65f1c0ffee/u);
  });

  it("puts bars with issues first and stays under 24 KB for a long take", () => {
    const bars = Array.from({ length: 400 }, (_, index) =>
      barFixture(`verse-bar-${String(index).padStart(3, "0")}`, {
        bar_class: index === 399 ? "late" : "in_pocket",
      }),
    );
    const digest = buildFeedbackDigest(
      takeAnalysisFixture({ bars }),
      { role: "main", source: "uploaded" },
      null,
    );
    expect(Buffer.byteLength(digest)).toBeLessThanOrEqual(DIGEST_BYTES_MAX);
    expect(digest.indexOf("ref=verse-bar-399")).toBeLessThan(digest.indexOf("ref=verse-bar-000"));
    expect(digest.match(/^- ref=/gmu)?.length).toBeLessThanOrEqual(120);
  });
});

describe("feedback items", () => {
  it("keeps items on bars the analysis has and drops the rest", () => {
    const item = { kind: "timing", severity: "focus", text: "Sit back on the snare." } as const;
    const kept = keepKnownBars(
      {
        summary: "Solid take.",
        strengths: [],
        drills: [],
        items: [
          { ...item, bar_ref: "verse-bar-02", occurrence: 1 },
          { ...item, bar_ref: "verse-bar-02", occurrence: 2 },
          { ...item, bar_ref: "made-up-bar", occurrence: 1 },
        ],
      },
      analysis,
    );
    expect(kept.items.map((entry) => `${entry.bar_ref}:${String(entry.occurrence)}`)).toEqual([
      "verse-bar-02:1",
    ]);
  });
});
