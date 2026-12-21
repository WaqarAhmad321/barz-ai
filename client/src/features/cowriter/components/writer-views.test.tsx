import { render, screen, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { describe, expect, it, vi } from "vitest";
import { loopSuggestion } from "../lib/writer-fixture";
import { applyWriterEvent, startWriterRun } from "../lib/writer-run";
import { WhyThisWon } from "./why-this-won";
import { WriterProgress } from "./writer-progress";

describe("WhyThisWon", () => {
  it("opens to the plan, the scores, the bars before and after, and judge notes", async () => {
    render(<WhyThisWon suggestion={loopSuggestion()} />);
    expect(screen.queryByText("A voice note")).toBeNull();
    await userEvent.click(screen.getByRole("button", { name: "Why this won" }));
    expect(screen.getByText("A voice note")).toBeInTheDocument();
    expect(screen.getByText("76 / 100")).toBeInTheDocument();
    const fixed = screen.getByRole("region", { name: "Bars fixed" });
    expect(within(fixed).getByText(/Bar 2 · kept/u)).toBeInTheDocument();
    expect(within(fixed).getByText("Sab theek tha")).toBeInTheDocument();
    expect(within(fixed).getByText("Mic pe jo bola")).toBeInTheDocument();
    expect(screen.getByText("Reads like a diary line.")).toBeInTheDocument();
  });
});

describe("WriterProgress", () => {
  it("shows the draft count, offers Stop while running and drops it when done", async () => {
    const onStop = vi.fn();
    let state = applyWriterEvent(startWriterRun(), { id: 0, event: "planning", data: {} });
    state = applyWriterEvent(state, { id: 1, event: "writing", data: { done: 1, total: 3 } });
    const { rerender } = render(<WriterProgress state={state} label="Verse" onStop={onStop} />);
    expect(screen.getByText("Writing drafts (1/3)")).toBeInTheDocument();
    await userEvent.click(screen.getByRole("button", { name: "Stop" }));
    expect(onStop).toHaveBeenCalledOnce();
    state = applyWriterEvent(state, {
      id: 2,
      event: "done",
      data: { suggestion: loopSuggestion() },
    });
    rerender(<WriterProgress state={state} label="Verse" onStop={onStop} />);
    expect(screen.queryByRole("button", { name: "Stop" })).toBeNull();
  });
});
