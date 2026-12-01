import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { fireEvent, render, screen } from "@testing-library/react";
import { describe, expect, it, vi } from "vitest";
import type { FeedbackState } from "@barz/shared";
import { sampleAnalysis } from "../../../../test/take-analysis-sample";
import { analysisKeys } from "../api/analysis-api";
import { FeedbackPanel } from "./feedback-panel";

const TAKE_ID = "65f1c0ffee0123456789aaaa";

function renderPanel(state: FeedbackState, onSelectBar = vi.fn()) {
  const queryClient = new QueryClient();
  queryClient.setQueryData(analysisKeys.feedback(TAKE_ID), state);
  render(
    <QueryClientProvider client={queryClient}>
      <FeedbackPanel takeId={TAKE_ID} analysis={sampleAnalysis} onSelectBar={onSelectBar} />
    </QueryClientProvider>,
  );
  return onSelectBar;
}

const READY: FeedbackState = {
  status: "ready",
  analysis_id: sampleAnalysis.id,
  job: null,
  feedback: {
    summary: "A confident take that rushes in the second bar.",
    strengths: ["Clear consonants."],
    items: [
      {
        bar_ref: "verse-bar-02",
        occurrence: 1,
        kind: "timing",
        severity: "focus",
        text: "Wait for the snare.",
      },
    ],
    drills: ["Clap the beat, then rap bar 1 over it."],
  },
  model: "claude-sonnet-5-5",
  failure: null,
  created_at: "2026-11-30T10:01:00.000Z",
};

describe("feedback panel", () => {
  it("shows the guidance and selects a bar from its item", () => {
    const onSelectBar = renderPanel(READY);
    expect(screen.getByText("A confident take that rushes in the second bar.")).toBeInTheDocument();
    expect(screen.getByText(/not a judgement of your art/u)).toBeInTheDocument();
    fireEvent.click(
      screen.getByRole("button", { name: /^Bar 2 · focus\s*Wait for the snare\.$/u }),
    );
    expect(onSelectBar).toHaveBeenCalledWith(1);
    expect(screen.getByRole("button", { name: "Regenerate" })).toBeEnabled();
  });

  it("explains a spent budget", () => {
    renderPanel({
      ...READY,
      status: "failed",
      feedback: null,
      model: null,
      failure: { code: "ai_budget_exceeded" },
    });
    expect(screen.getByRole("alert")).toHaveTextContent(/AI budget is used up/u);
    expect(screen.getByRole("button", { name: "Get feedback" })).toBeEnabled();
  });
});
