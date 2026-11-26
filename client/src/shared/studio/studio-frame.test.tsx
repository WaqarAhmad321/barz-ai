import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { render, screen } from "@testing-library/react";
import { MemoryRouter } from "react-router";
import { describe, expect, it } from "vitest";
import { ShortcutsProvider } from "@/shared/shortcuts/shortcuts-provider";
import { StudioFrame } from "./studio-frame";

describe("StudioFrame bottom tabs", () => {
  it("keep their full height above the home indicator: the inset pads the bar, not the tabs", () => {
    render(
      <QueryClientProvider client={new QueryClient()}>
        <MemoryRouter initialEntries={["/songs/65f1c0ffee0123456789abcd/write"]}>
          <ShortcutsProvider>
            <StudioFrame songId="65f1c0ffee0123456789abcd">
              <p>editor</p>
            </StudioFrame>
          </ShortcutsProvider>
        </MemoryRouter>
      </QueryClientProvider>,
    );
    const bottomBar = screen
      .getAllByRole("navigation", { name: "Song" })
      .find((nav) => nav.className.includes("safe-area-inset-bottom"));
    expect(bottomBar).toBeDefined();
    expect(bottomBar?.className).not.toMatch(/\bh-bottombar\b/);
    expect(bottomBar?.querySelector("ul")?.className).toMatch(/\bh-bottombar\b/);
  });
});
