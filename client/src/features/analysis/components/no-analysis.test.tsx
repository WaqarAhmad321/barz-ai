import { render, screen } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { describe, expect, it, vi } from "vitest";
import { NoAnalysis } from "./no-analysis";

describe("a take without an analysis to show", () => {
  it.each([
    ["ready", "Couldn't analyse this take", "Analyse again"],
    ["failed", "Couldn't analyse this take", "Analyse again"],
    ["none", "This take hasn't been analysed yet", "Analyse this take"],
  ] as const)("says so and offers a way forward when it is %s", async (status, title, action) => {
    const onAnalyse = vi.fn();
    render(<NoAnalysis status={status} pending={false} onAnalyse={onAnalyse} />);
    expect(screen.getByText(title)).toBeInTheDocument();
    await userEvent.click(screen.getByRole("button", { name: action }));
    expect(onAnalyse).toHaveBeenCalledOnce();
  });
});
