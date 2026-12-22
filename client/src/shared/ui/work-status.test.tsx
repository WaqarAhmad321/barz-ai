import { act, render, screen } from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { WorkStatus } from "./work-status";

const NOW = new Date("2026-01-01T10:00:00Z");

beforeEach(() => {
  vi.useFakeTimers({ now: NOW });
});

afterEach(() => {
  vi.useRealTimers();
});

describe("WorkStatus", () => {
  it("names the stage and counts the time since it began", () => {
    render(<WorkStatus label="Saving your take" since="2026-01-01T09:59:48Z" />);
    expect(screen.getByRole("status")).toHaveTextContent("Saving your take");
    expect(screen.getByText("0:12")).toBeInTheDocument();
    act(() => {
      vi.advanceTimersByTime(3000);
    });
    expect(screen.getByText("0:15")).toBeInTheDocument();
  });

  it("counts from now when the record is old or the clocks disagree", () => {
    render(<WorkStatus label="Checking timing" since="2025-12-01T00:00:00Z" />);
    expect(screen.getByText("0:00")).toBeInTheDocument();
  });
});
