import { describe, expect, it } from "vitest";
import { barFixture, takeAnalysisFixture } from "../../../test/support/take-analysis.js";
import { compareTakes, type ComparedTake } from "./comparison.js";

const REFS = ["verse-bar-01", "verse-bar-02", "verse-bar-03", "verse-bar-04", "verse-bar-05"];

function take(
  name: string,
  spreads: readonly number[],
  extra: Partial<ComparedTake> = {},
): ComparedTake {
  return {
    name,
    beat_id: "65f1c0ffee0123456789beef",
    analysis: takeAnalysisFixture({
      bars: spreads.map((spread, index) =>
        barFixture(REFS[index] ?? "verse-bar-99", { spread_ms: spread, measure: index + 1 }),
      ),
    }),
    ...extra,
  };
}

describe("take comparison", () => {
  it("compares aligned takes bar by bar and names runs one take wins", () => {
    const result = compareTakes(
      take("Take 1", [10, 12, 11, 9, 30]),
      take("Take 2", [25, 24, 30, 20, 31]),
    );
    expect(result.basis).toBe("bars");
    expect(result.units.map((unit) => unit.tighter)).toEqual(["a", "a", "a", "a", "tie"]);
    expect(result.guidance).toContain("Take 1 is tighter on bars 1–4.");
    expect(result.version_warning).toBe(false);
  });

  it("treats spreads under 5 ms apart as a tie and gives no run shorter than 4", () => {
    const result = compareTakes(take("A", [10, 10, 30]), take("B", [13, 30, 10]));
    expect(result.units.map((unit) => unit.tighter)).toEqual(["tie", "a", "b"]);
    expect(result.guidance.filter((line) => line.includes(" on "))).toEqual([]);
  });

  it("falls back to measures on the same beat, then to the summary", () => {
    const fallback = (name: string, beat: string | null) =>
      take(name, [10, 20], {
        beat_id: beat,
        analysis: takeAnalysisFixture({
          alignment: {
            ...takeAnalysisFixture().alignment,
            method: "onset_fallback",
            failure_reason: "low_coverage",
          },
          timing_unit: "measures",
          bars: [barFixture("measure-1", { measure: 1 }), barFixture("measure-2", { measure: 2 })],
        }),
      });
    expect(compareTakes(fallback("A", "beat-1"), fallback("B", "beat-1"))).toMatchObject({
      basis: "measures",
      units: [{ label: "Measure 1" }, { label: "Measure 2" }],
    });
    const summary = compareTakes(fallback("A", "beat-1"), fallback("B", null));
    expect(summary.basis).toBe("summary");
    expect(summary.units).toEqual([]);
  });

  it("warns when the analyses come from different major versions", () => {
    const newer = take("B", [10]);
    const result = compareTakes(take("A", [10]), {
      ...newer,
      analysis: { ...newer.analysis, analyzer_version: "2.0.0" },
    });
    expect(result.version_warning).toBe(true);
  });

  it("says which take is tighter overall", () => {
    const a = take("A", [10]);
    const result = compareTakes(
      { ...a, analysis: { ...a.analysis, summary: { ...a.analysis.summary, tightness_ms: 12 } } },
      take("B", [10]),
    );
    expect(result.guidance[0]).toBe("A is tighter overall: words sit 12 ms apart against 20 ms.");
  });
});
