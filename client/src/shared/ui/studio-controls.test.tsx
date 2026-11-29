import { act, fireEvent, render, screen } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { useState } from "react";
import { describe, expect, it, vi } from "vitest";
import { AbToggle, type AbSide } from "./ab-toggle";
import { JobProgress } from "./job-progress";
import { Knob } from "./knob";
import { LevelMeter } from "./level-meter";

function formatDb(value: number): string {
  return `${value.toFixed(1)} dB`;
}

function ControlledKnob() {
  const [value, setValue] = useState(0);
  return (
    <Knob
      label="Gain"
      value={value}
      onValueChange={setValue}
      min={-24}
      max={24}
      step={0.5}
      defaultValue={0}
      format={formatDb}
    />
  );
}

describe("Knob", () => {
  it("is a labelled slider that answers arrows, Page and Home/End", async () => {
    render(<ControlledKnob />);
    const knob = screen.getByRole("slider", { name: "Gain" });
    knob.focus();
    await userEvent.keyboard("{ArrowUp}");
    expect(knob).toHaveAttribute("aria-valuetext", "0.5 dB");
    await userEvent.keyboard("{PageUp}");
    expect(knob).toHaveAttribute("aria-valuenow", "5.5");
    await userEvent.keyboard("{End}");
    expect(knob).toHaveAttribute("aria-valuenow", "24");
    await userEvent.keyboard("{Home}");
    expect(knob).toHaveAttribute("aria-valuenow", "-24");
    await userEvent.dblClick(knob);
    expect(knob).toHaveAttribute("aria-valuenow", "0");
  });

  it("leaves the wheel to the page until it is focused, then takes it", () => {
    render(<ControlledKnob />);
    const knob = screen.getByRole("slider", { name: "Gain" });
    expect(fireEvent.wheel(knob, { deltaY: -100 })).toBe(true);
    expect(knob).toHaveAttribute("aria-valuenow", "0");
    knob.focus();
    expect(fireEvent.wheel(knob, { deltaY: -100 })).toBe(false);
    expect(knob).toHaveAttribute("aria-valuenow", "0.5");
  });
});

function ControlledAb() {
  const [side, setSide] = useState<AbSide>("a");
  return <AbToggle value={side} onValueChange={setSide} offsetText="After −4.2 dB for matching" />;
}

describe("AbToggle", () => {
  it("swaps sides with the arrow keys and keeps one tab stop", async () => {
    render(<ControlledAb />);
    const before = screen.getByRole("radio", { name: "Before" });
    const after = screen.getByRole("radio", { name: "After" });
    expect(before).toHaveAttribute("aria-checked", "true");
    expect(after).toHaveAttribute("tabindex", "-1");
    before.focus();
    await userEvent.keyboard("{ArrowRight}");
    expect(after).toHaveAttribute("aria-checked", "true");
    expect(after).toHaveFocus();
    expect(screen.getByText("After −4.2 dB for matching")).toBeInTheDocument();
  });
});

const STEPS = [
  { id: "upload", label: "Uploading" },
  { id: "check", label: "Checking the file" },
  { id: "tempo", label: "Finding the tempo" },
];

describe("JobProgress", () => {
  it("marks the current step and never invents a percentage", () => {
    const { container } = render(
      <JobProgress steps={STEPS} currentStepId="check" status="running" />,
    );
    expect(screen.getByText("Checking the file").closest("li")).toHaveAttribute(
      "aria-current",
      "step",
    );
    expect(container.querySelector("[style*='scaleX']")).toBeNull();
  });

  it("draws a real fraction as a scaled bar", () => {
    const { container } = render(
      <JobProgress steps={STEPS} currentStepId="upload" status="running" fraction={0.4} />,
    );
    expect(container.querySelector("[style*='scaleX(0.4)']")).not.toBeNull();
  });

  it("shows the failure with its detail and a retry, and announces it", async () => {
    const onRetry = vi.fn();
    render(
      <JobProgress
        steps={STEPS}
        currentStepId="tempo"
        status="failed"
        detail="The file has no audio we can read."
        onRetry={onRetry}
      />,
    );
    expect(screen.getByText("The file has no audio we can read.")).toBeInTheDocument();
    expect(screen.getByText("Finding the tempo failed.")).toBeInTheDocument();
    await userEvent.click(screen.getByRole("button", { name: "Try again" }));
    expect(onRetry).toHaveBeenCalledOnce();
  });

  it("shows elapsed time after ten seconds", () => {
    vi.useFakeTimers();
    vi.setSystemTime(100_000);
    render(<JobProgress steps={STEPS} currentStepId="tempo" status="running" startedAt={95_000} />);
    expect(screen.queryByText(/so far/)).toBeNull();
    act(() => {
      vi.advanceTimersByTime(6_000);
    });
    expect(screen.getByText("0:11 so far")).toBeInTheDocument();
    vi.useRealTimers();
  });
});

describe("LevelMeter", () => {
  it("latches the clip light until it is clicked and announces it", async () => {
    const onClearClip = vi.fn();
    const { rerender } = render(
      <LevelMeter
        levelDb={-20}
        clipped={false}
        onClearClip={onClearClip}
        clipLabel="Main vocal clipped"
      />,
    );
    expect(screen.getByRole("button", { name: "No clipping" })).toBeDisabled();
    rerender(
      <LevelMeter levelDb={-1} clipped onClearClip={onClearClip} clipLabel="Main vocal clipped" />,
    );
    expect(screen.getByText("Main vocal clipped")).toBeInTheDocument();
    await userEvent.click(screen.getByRole("button", { name: "Main vocal clipped. Clear clip" }));
    expect(onClearClip).toHaveBeenCalledOnce();
  });
});
