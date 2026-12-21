import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { render, screen, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { MemoryRouter, Route, Routes, useLocation } from "react-router";
import { describe, expect, it } from "vitest";
import { ShortcutsProvider } from "@/shared/shortcuts/shortcuts-provider";
import { StudioFrame } from "./studio-frame";

const SONG_ID = "65f1c0ffee0123456789abcd";

function Where() {
  return <output aria-label="Address">{useLocation().pathname}</output>;
}

function renderFrame(path = `/songs/${SONG_ID}/write`) {
  return render(
    <QueryClientProvider client={new QueryClient()}>
      <MemoryRouter initialEntries={[path]}>
        <ShortcutsProvider>
          <Routes>
            <Route
              path="/songs/:songId/*"
              element={
                <StudioFrame songId={SONG_ID} transport={<p>transport</p>}>
                  <textarea aria-label="Bar 1" />
                  <Where />
                </StudioFrame>
              }
            />
          </Routes>
        </ShortcutsProvider>
      </MemoryRouter>
    </QueryClientProvider>,
  );
}

describe("StudioFrame", () => {
  it("navigates by the step rail, marking the current step, even before the song loads", () => {
    renderFrame(`/songs/${SONG_ID}/record/new`);
    const rail = screen.getByRole("navigation", { name: "Song" });
    const record = within(rail).getByRole("link", { name: "Record" });
    expect(record).toHaveAttribute("aria-current", "step");
    expect(record).toHaveAttribute("href", `/songs/${SONG_ID}/record`);
    expect(within(rail).getByRole("link", { name: "Stems" })).toHaveAttribute(
      "href",
      `/songs/${SONG_ID}/stems`,
    );
    // Release opens Mix until the Release slice.
    expect(within(rail).getByRole("link", { name: "Release" })).toHaveAttribute(
      "href",
      `/songs/${SONG_ID}/mix`,
    );
    expect(screen.getByRole("link", { name: "History" })).toHaveAttribute(
      "href",
      `/songs/${SONG_ID}/history`,
    );
  });

  it("goes to a step on its number key, but never while typing; Ctrl/Cmd works while typing", async () => {
    renderFrame();
    await userEvent.keyboard("3");
    expect(screen.getByRole("status", { name: "Address" })).toHaveTextContent(
      `/songs/${SONG_ID}/stems`,
    );

    await userEvent.click(screen.getByRole("textbox", { name: "Bar 1" }));
    await userEvent.keyboard("4");
    expect(screen.getByRole("textbox", { name: "Bar 1" })).toHaveValue("4");
    expect(screen.getByRole("status", { name: "Address" })).toHaveTextContent(
      `/songs/${SONG_ID}/stems`,
    );

    await userEvent.keyboard("{Control>}2{/Control}");
    expect(screen.getByRole("status", { name: "Address" })).toHaveTextContent(
      `/songs/${SONG_ID}/record`,
    );
  });

  it("pads the transport bar, not the bar itself, above the home indicator", () => {
    renderFrame();
    const transport = screen.getByText("transport").parentElement;
    expect(transport?.className).toMatch(/safe-area-inset-bottom/);
  });
});
