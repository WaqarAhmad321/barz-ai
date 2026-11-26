import { render, screen } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { useState } from "react";
import { beforeAll, describe, expect, it, vi } from "vitest";
import { PeaksWaveform, type TimeRange } from "./peaks-waveform";

const peaks = {
  version: 1,
  peaks_per_second: 100,
  duration_ms: 200_000,
  data: [0.2, 0.6, 0.9, 0.4],
};

beforeAll(() => {
  window.ResizeObserver = class {
    observe(): void {
      return;
    }
    unobserve(): void {
      return;
    }
    disconnect(): void {
      return;
    }
  };
  HTMLCanvasElement.prototype.getContext = () => null;
});

function SeekableWaveform({ bpm }: { bpm: number | null }) {
  const [position, setPosition] = useState(12);
  return (
    <PeaksWaveform
      label="Beat waveform"
      state={{ kind: "ready", peaks }}
      height={64}
      positionSeconds={position}
      onSeek={setPosition}
      bpm={bpm}
    />
  );
}

function SelectableWaveform() {
  const [selection, setSelection] = useState<TimeRange | null>(null);
  return (
    <PeaksWaveform
      label="Loop"
      state={{ kind: "ready", peaks }}
      height={64}
      positionSeconds={12}
      onSeek={vi.fn()}
      selection={selection}
      onSelectionChange={setSelection}
    />
  );
}

describe("PeaksWaveform", () => {
  it("extends a selection from the playhead with Shift+Arrow and clears it with Escape", async () => {
    render(<SelectableWaveform />);
    const slider = screen.getByRole("slider", { name: "Loop" });
    slider.focus();
    await userEvent.keyboard("{Shift>}{ArrowRight}{ArrowRight}{ArrowRight}{/Shift}");
    expect(slider).toHaveAttribute("aria-valuetext", "0:12 of 3:20, selected 0:12 to 0:15");
    await userEvent.keyboard("{Shift>}{ArrowLeft}{/Shift}");
    expect(slider).toHaveAttribute("aria-valuetext", "0:12 of 3:20, selected 0:12 to 0:14");
    await userEvent.keyboard("{Shift>}{ArrowLeft}{ArrowLeft}{ArrowLeft}{/Shift}");
    expect(slider).toHaveAttribute("aria-valuetext", "0:12 of 3:20, selected 0:11 to 0:12");
    await userEvent.keyboard("{Escape}");
    expect(slider).toHaveAttribute("aria-valuetext", "0:12 of 3:20");
  });

  it("is a slider that seeks by beat with the arrow keys", async () => {
    render(<SeekableWaveform bpm={120} />);
    const slider = screen.getByRole("slider", { name: "Beat waveform" });
    expect(slider).toHaveAttribute("aria-valuetext", "0:12 of 3:20");
    slider.focus();
    await userEvent.keyboard("{ArrowRight}{ArrowRight}");
    expect(slider).toHaveAttribute("aria-valuenow", "13");
    await userEvent.keyboard("{End}");
    expect(slider).toHaveAttribute("aria-valuetext", "3:20 of 3:20");
  });

  it("steps one second without a tempo", async () => {
    render(<SeekableWaveform bpm={null} />);
    const slider = screen.getByRole("slider");
    slider.focus();
    await userEvent.keyboard("{ArrowLeft}");
    expect(slider).toHaveAttribute("aria-valuenow", "11");
  });

  it("shows loading, processing and error states", async () => {
    const onRetry = vi.fn();
    const { rerender } = render(
      <PeaksWaveform
        label="Take"
        state={{ kind: "loading" }}
        height={40}
        positionSeconds={0}
        onSeek={vi.fn()}
      />,
    );
    expect(screen.getByRole("status")).toHaveTextContent("Loading audio");
    rerender(
      <PeaksWaveform
        label="Take"
        state={{ kind: "processing", label: "Finding the tempo…" }}
        height={40}
        positionSeconds={0}
        onSeek={vi.fn()}
      />,
    );
    expect(screen.getByText("Finding the tempo…")).toBeInTheDocument();
    rerender(
      <PeaksWaveform
        label="Take"
        state={{ kind: "error", onRetry }}
        height={40}
        positionSeconds={0}
        onSeek={vi.fn()}
      />,
    );
    await userEvent.click(screen.getByRole("button", { name: "Retry" }));
    expect(onRetry).toHaveBeenCalledOnce();
  });
});
