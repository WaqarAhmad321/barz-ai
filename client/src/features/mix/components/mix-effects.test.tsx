import { render, screen, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { describe, expect, it, vi } from "vitest";
import type { MixPatch, TrackPatch } from "@barz/shared";
import { mixFixture } from "../../../../test/mix-sample";
import { MixEffects } from "./mix-effects";

function renderEffects() {
  const onEditMix = vi.fn<(patch: MixPatch) => void>();
  const onEditTrack = vi.fn<(trackId: string, patch: TrackPatch) => void>();
  render(
    <MixEffects
      mix={mixFixture()}
      names={() => "Take 1"}
      lastMaster={null}
      onEditMix={onEditMix}
      onEditTrack={onEditTrack}
    />,
  );
  return { onEditMix, onEditTrack };
}

describe("MixEffects", () => {
  it("shows the whole-song effects as cards", () => {
    renderEffects();
    const titles = within(screen.getByRole("list", { name: "Mix effects" }))
      .getAllByRole("heading", { level: 3 })
      .map((heading) => heading.textContent);
    expect(titles).toEqual([
      "Reverb",
      "Delay",
      "Beat ducking",
      "Stereo",
      "Master tone",
      "Master limiter & loudness",
    ]);
  });

  it("switches beat ducking off and edits bus and track fields", async () => {
    const { onEditMix, onEditTrack } = renderEffects();
    await userEvent.click(screen.getByRole("switch", { name: "Beat ducking on" }));
    expect(onEditMix).toHaveBeenCalledWith({ beat: { duck: { mode: "off" } } });

    const size = screen.getByRole("slider", { name: "Reverb size" });
    expect(size).toHaveAttribute("aria-valuetext", "45%");
    size.focus();
    await userEvent.keyboard("{ArrowUp}");
    expect(onEditMix).toHaveBeenLastCalledWith({ buses: { reverb: { size: 0.46 } } });

    const pan = screen.getByRole("slider", { name: "Take 1 pan" });
    pan.focus();
    await userEvent.keyboard("{ArrowLeft}");
    expect(onEditTrack).toHaveBeenCalledWith("65f1c0ffee0123456789ab01", { pan: -1 });
  });

  it("only offers free delay time and custom loudness when they apply", () => {
    renderEffects();
    expect(screen.getByRole("slider", { name: "Delay time" })).toHaveAttribute(
      "aria-disabled",
      "true",
    );
    expect(
      screen.getByRole("slider", { name: "Master limiter & loudness custom lufs" }),
    ).toHaveAttribute("aria-disabled", "true");
    expect(screen.getByText("Always on")).toBeInTheDocument();
  });
});
