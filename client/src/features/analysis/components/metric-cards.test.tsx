import { render, screen } from "@testing-library/react";
import { describe, expect, it } from "vitest";
import { sampleAnalysis } from "../../../../test/take-analysis-sample";
import { MetricCards } from "./metric-cards";

const unmatched = {
  ...sampleAnalysis,
  timing_unit: "measures" as const,
  alignment: {
    ...sampleAnalysis.alignment,
    method: "onset_fallback" as const,
    failure_reason: "low_coverage" as const,
  },
  bars: sampleAnalysis.bars.map((bar) => ({ ...bar, written: null })),
};

describe("metric cards", () => {
  it("compares syllables with the lyrics once they are matched", () => {
    render(<MetricCards analysis={sampleAnalysis} />);
    expect(screen.getByText("What you delivered matches what you wrote.")).toBeInTheDocument();
    expect(screen.getByText(/86% of words in your pocket/u)).toBeInTheDocument();
  });

  it("claims no syllable match when the lyrics weren't matched", () => {
    render(<MetricCards analysis={unmatched} />);
    expect(screen.getByText(/^Lyrics weren't matched to this take/u)).toBeInTheDocument();
    expect(screen.queryByText(/matches what you wrote/u)).not.toBeInTheDocument();
    expect(screen.getByText(/86% of syllables in your pocket/u)).toBeInTheDocument();
  });

  it("gives no run length when no breath was picked up", () => {
    render(
      <MetricCards
        analysis={{
          ...sampleAnalysis,
          breath_plan: {
            breaths_per_minute: 0,
            longest_run_s: 61.1,
            longest_run_flagged: true,
            mid_bar_breaths: 0,
          },
        }}
      />,
    );
    expect(screen.getByText(/^No breaths were loud enough to pick up/u)).toBeInTheDocument();
    expect(screen.queryByText(/61\.1 s/u)).not.toBeInTheDocument();
  });
});
