import { render, screen } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { describe, expect, it, vi } from "vitest";
import { ApiStatusView } from "./api-status-view";

describe("ApiStatusView", () => {
  it("announces the checking and healthy states", () => {
    const { rerender } = render(<ApiStatusView state={{ kind: "checking" }} onRetry={vi.fn()} />);
    expect(screen.getByText("Checking the API…")).toBeInTheDocument();

    rerender(<ApiStatusView state={{ kind: "up" }} onRetry={vi.fn()} />);
    expect(screen.getByText("API is healthy")).toBeInTheDocument();
    expect(screen.queryByRole("button", { name: "Retry" })).not.toBeInTheDocument();
  });

  it("shows the error detail and retries on click", async () => {
    const onRetry = vi.fn();
    render(
      <ApiStatusView
        state={{ kind: "down", detail: "BARZ AI can't be reached.", retrying: false }}
        onRetry={onRetry}
      />,
    );
    expect(screen.getByText("API is unreachable")).toBeInTheDocument();
    expect(screen.getByText("BARZ AI can't be reached.")).toBeInTheDocument();
    await userEvent.click(screen.getByRole("button", { name: "Retry" }));
    expect(onRetry).toHaveBeenCalledOnce();
  });

  it("disables the button while a retry is in flight", () => {
    render(
      <ApiStatusView state={{ kind: "down", detail: "Down.", retrying: true }} onRetry={vi.fn()} />,
    );
    expect(screen.getByRole("button", { name: "Retrying…" })).toBeDisabled();
  });
});
