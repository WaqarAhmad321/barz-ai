import { render, screen } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { Music } from "lucide-react";
import { describe, expect, it, vi } from "vitest";
import { Button } from "./button";
import { EmptyState } from "./empty-state";
import { ErrorState } from "./error-state";
import { LoadingBlock } from "./loading-block";

describe("state blocks", () => {
  it("offers one next action when empty", () => {
    render(
      <EmptyState icon={Music} title="No songs yet." action={<Button>Start writing</Button>} />,
    );
    expect(screen.getByText("No songs yet.")).toBeInTheDocument();
    expect(screen.getByRole("button", { name: "Start writing" })).toBeInTheDocument();
  });

  it("retries from an error and disables while retrying", async () => {
    const onRetry = vi.fn();
    const { rerender } = render(
      <ErrorState
        title="Couldn't load your songs."
        detail="Can't reach BARZ AI."
        onRetry={onRetry}
      />,
    );
    await userEvent.click(screen.getByRole("button", { name: "Try again" }));
    expect(onRetry).toHaveBeenCalledOnce();
    rerender(
      <ErrorState
        title="Couldn't load your songs."
        detail="Can't reach BARZ AI."
        onRetry={onRetry}
        retrying
      />,
    );
    expect(screen.getByRole("button", { name: "Retrying…" })).toBeDisabled();
  });

  it("names what is loading for screen readers", () => {
    render(<LoadingBlock label="Loading your songs" />);
    expect(screen.getByRole("status")).toHaveTextContent("Loading your songs");
  });
});
