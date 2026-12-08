import { render, screen, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { useState } from "react";
import { describe, expect, it, vi } from "vitest";
import type { MixPresets, MixTrack, TrackPatch } from "@barz/shared";
import { mixTrackFixture } from "../../../../test/mix-sample";
import { EffectsRack } from "./effects-rack";

const PRESETS: MixPresets = {
  presets: [],
  macros: [
    { id: "punch", name: "Punch", description: "" },
    { id: "presence", name: "Presence", description: "" },
  ],
  targets: [],
  chain_bounds: {},
  mix_bounds: {},
};

const CHAIN_TITLES = [
  "Input level",
  "Hum removal",
  "Noise reduction",
  "High-pass filter",
  "Plosive control",
  "Breath reduction",
  "Noise gate",
  "Vocal rider",
  "Parametric EQ",
  "Compressor",
  "Parallel compression",
  "Multiband compressor",
  "Tone & Air",
  "De-esser",
  "Color (low-pass / lo-fi)",
  "Saturation",
  "Doubler",
  "Limiter",
];

function renderRack(track: MixTrack = mixTrackFixture(), live = false) {
  const onEdit = vi.fn<(patch: TrackPatch) => void>();
  render(<EffectsRack track={track} name="Take 1" presets={PRESETS} live={live} onEdit={onEdit} />);
  return onEdit;
}

function card(title: string) {
  return screen.getByRole("region", { name: title });
}

describe("EffectsRack", () => {
  it("shows every stage of the chain as a card, in the order it runs", () => {
    renderRack();
    const chain = screen.getByRole("list", { name: "Vocal chain" });
    const titles = within(chain)
      .getAllByRole("heading", { level: 3 })
      .map((heading) => heading.textContent);
    expect(titles).toEqual(CHAIN_TITLES);
    expect(within(card("Limiter")).getByText("Always on")).toBeInTheDocument();
    expect(within(card("Limiter")).queryByRole("switch")).toBeNull();
  });

  it("switches the de-esser off through the bypass and shows it bypassed", async () => {
    const onEdit = renderRack();
    const deEsser = card("De-esser");
    expect(deEsser).toHaveAttribute("data-state", "on");
    await userEvent.click(within(deEsser).getByRole("switch", { name: "De-esser on" }));
    expect(onEdit).toHaveBeenCalledWith({ bypass: { de_ess: true } });
  });

  it("switches on a stage the preset leaves off", async () => {
    const onEdit = renderRack();
    const gate = card("Noise gate");
    expect(gate).toHaveAttribute("data-state", "bypassed");
    await userEvent.click(within(gate).getByRole("switch", { name: "Noise gate on" }));
    expect(onEdit).toHaveBeenCalledWith({
      bypass: { gate: false },
      overrides: { gate: { enabled: true } },
    });
  });

  it("switches on the vocal rider and the multiband compressor through the bypass", async () => {
    const onEdit = renderRack(mixTrackFixture({ bypass: { rider: true, multiband: true } }));
    expect(card("Vocal rider")).toHaveAttribute("data-state", "bypassed");
    await userEvent.click(
      within(card("Vocal rider")).getByRole("switch", { name: "Vocal rider on" }),
    );
    expect(onEdit).toHaveBeenCalledWith({ bypass: { rider: false } });
    await userEvent.click(
      within(card("Multiband compressor")).getByRole("switch", { name: "Multiband compressor on" }),
    );
    expect(onEdit).toHaveBeenCalledWith({ bypass: { multiband: false } });
  });

  it("shows the movable effects in the track's own order and moves one earlier", async () => {
    const order = [
      "compressor",
      "eq_corrective",
      "parallel",
      "multiband",
      "eq_tone",
      "de_ess",
      "color",
      "saturation",
    ] as const;
    const onEdit = renderRack(mixTrackFixture({ stage_order: [...order] }));
    const titles = within(screen.getByRole("list", { name: "Vocal chain" }))
      .getAllByRole("heading", { level: 3 })
      .map((heading) => heading.textContent);
    expect(titles.indexOf("Compressor")).toBeLessThan(titles.indexOf("Parametric EQ"));
    expect(screen.getByRole("button", { name: "Move Compressor earlier" })).toBeDisabled();
    expect(within(card("Noise gate")).queryByRole("button", { name: /Move/ })).toBeNull();
    await userEvent.click(screen.getByRole("button", { name: "Move Parametric EQ earlier" }));
    expect(onEdit).toHaveBeenCalledWith({
      stage_order: ["eq_corrective", "compressor", ...order.slice(2)],
    });
    await userEvent.click(screen.getByRole("button", { name: "Reset effect order" }));
    expect(onEdit).toHaveBeenCalledWith({ stage_order: null });
  });

  it("labels the stages live sound skips only while live sound is on", () => {
    renderRack(mixTrackFixture(), true);
    const note = /Live sound skips this one/;
    const card = screen.getByRole("region", { name: "Noise reduction" });
    expect(within(card).getByText(note)).toBeInTheDocument();
    expect(
      within(screen.getByRole("region", { name: "Compressor" })).queryByText(note),
    ).not.toBeInTheDocument();
  });

  it("shows no live labels while live sound is off", () => {
    renderRack();
    expect(screen.queryByText(/Live sound skips this one/)).not.toBeInTheDocument();
  });

  it("dims a bypassed card", () => {
    renderRack(mixTrackFixture({ bypass: { de_ess: true } }));
    expect(card("De-esser")).toHaveAttribute("data-state", "bypassed");
    expect(within(card("De-esser")).getByRole("switch")).not.toBeChecked();
  });

  it("turns a knob into an override of that parameter", async () => {
    const onEdit = renderRack();
    const threshold = screen.getByRole("slider", { name: "Compressor threshold" });
    expect(threshold).toHaveAttribute("aria-valuetext", "−14.0 dB");
    threshold.focus();
    await userEvent.keyboard("{ArrowUp}");
    expect(onEdit).toHaveBeenCalledWith({
      overrides: { compressor: { peak_threshold_db: -13.5 } },
    });
  });

  it("marks overrides with a reset, and macro and auto values with M and A", async () => {
    const track = mixTrackFixture({
      overrides: { compressor: { peak_threshold_db: -20 } },
      macros: { ...mixTrackFixture().macros, presence: 80 },
      auto: {
        analysis_id: null,
        analyzer_version: null,
        status: "ready",
        actions: [{ code: "high_pass", measured: 110, unit: "Hz", setting: "high-pass" }],
      },
    });
    const onEdit = renderRack(track);
    expect(within(card("Compressor")).getByText("Override")).toBeInTheDocument();
    expect(within(card("Tone & Air")).getByText("Set by the Presence macro")).toBeInTheDocument();
    expect(within(card("High-pass filter")).getByText("Set by auto")).toBeInTheDocument();
    await userEvent.click(screen.getByRole("button", { name: "Reset Compressor threshold" }));
    expect(onEdit).toHaveBeenCalledWith({
      overrides: { compressor: { peak_threshold_db: null } },
    });
    await userEvent.click(screen.getByRole("button", { name: "Reset Compressor" }));
    expect(onEdit).toHaveBeenLastCalledWith({ overrides: { compressor: null } });
  });

  it("draws the EQ and tone responses and the compressor curve", () => {
    renderRack();
    expect(
      within(card("Parametric EQ")).getByRole("img", {
        name: "Parametric EQ response: -3.0 dB at 300 Hz",
      }),
    ).toBeInTheDocument();
    expect(
      within(card("Tone & Air")).getByRole("img", { name: /warmth 0\.5 dB, presence 2\.0 dB/u }),
    ).toBeInTheDocument();
    expect(
      within(card("Compressor")).getByRole("img", { name: "Compressor transfer curve" }),
    ).toBeInTheDocument();
  });

  it("edits the EQ bells as one list", async () => {
    const onEdit = renderRack();
    await userEvent.click(screen.getByRole("button", { name: "Add bell" }));
    expect(onEdit).toHaveBeenLastCalledWith({
      overrides: {
        eq_corrective: {
          bells: [
            { freq_hz: 300, gain_db: -3, q: 1.4 },
            { freq_hz: 1000, gain_db: -3, q: 1.4 },
          ],
        },
      },
    });
    await userEvent.click(screen.getByRole("button", { name: "Remove bell 1" }));
    expect(onEdit).toHaveBeenLastCalledWith({ overrides: { eq_corrective: { bells: [] } } });
  });

  it("shows the edit at once when the parent applies it", async () => {
    function Live() {
      const [track, setTrack] = useState(mixTrackFixture());
      return (
        <EffectsRack
          track={track}
          name="Take 1"
          live={false}
          presets={PRESETS}
          onEdit={(patch) => {
            setTrack((current) => ({
              ...current,
              bypass: { ...current.bypass, ...patch.bypass },
            }));
          }}
        />
      );
    }
    render(<Live />);
    await userEvent.click(screen.getByRole("switch", { name: "De-esser on" }));
    expect(card("De-esser")).toHaveAttribute("data-state", "bypassed");
  });
});
