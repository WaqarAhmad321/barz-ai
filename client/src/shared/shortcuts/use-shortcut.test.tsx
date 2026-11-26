import { render, screen } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { describe, expect, it, vi } from "vitest";
import { shortcutsPreference } from "@/shared/preferences/preferences";
import { useShortcut } from "./shortcuts-context";
import { ShortcutsProvider } from "./shortcuts-provider";

function Harness({ onNew, onTab }: { onNew: () => void; onTab: () => void }) {
  useShortcut({ keys: "n", scope: "Your studio", description: "New song", handler: onNew });
  useShortcut({ keys: "mod+2", scope: "Studio", description: "Go to Record", handler: onTab });
  return <input aria-label="Search songs" />;
}

describe("useShortcut", () => {
  it("obeys the single-key toggle while Ctrl shortcuts keep working", async () => {
    const onNew = vi.fn();
    const onTab = vi.fn();
    render(
      <ShortcutsProvider>
        <Harness onNew={onNew} onTab={onTab} />
      </ShortcutsProvider>,
    );
    await userEvent.keyboard("n");
    expect(onNew).toHaveBeenCalledOnce();

    shortcutsPreference.set("off");
    await userEvent.keyboard("n");
    await userEvent.keyboard("{Control>}2{/Control}");
    expect(onNew).toHaveBeenCalledOnce();
    expect(onTab).toHaveBeenCalledOnce();

    shortcutsPreference.set("on");
    await userEvent.click(screen.getByRole("textbox", { name: "Search songs" }));
    await userEvent.keyboard("n");
    expect(onNew).toHaveBeenCalledOnce();
    expect(screen.getByRole("textbox")).toHaveValue("n");
  });
});
