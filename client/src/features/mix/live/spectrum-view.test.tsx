import { render, screen } from "@testing-library/react";
import { afterEach, describe, expect, it, vi } from "vitest";
import { SpectrumView, type SpectrumSource } from "./spectrum-view";

function fakeAnalyser(): SpectrumSource {
  return {
    frequencyBinCount: 1024,
    context: { sampleRate: 48_000 },
    getFloatFrequencyData: (bins) => {
      bins.fill(-40);
    },
  };
}

afterEach(() => {
  vi.restoreAllMocks();
});

describe("SpectrumView", () => {
  it("is a labelled image and draws nothing per frame without an analyser", () => {
    const frame = vi.spyOn(window, "requestAnimationFrame");
    render(<SpectrumView analyser={null} playing />);
    expect(screen.getByRole("img", { name: /frequency spectrum/i })).toBeInTheDocument();
    expect(frame).not.toHaveBeenCalled();
  });

  it("animates only while playing", () => {
    const frame = vi.spyOn(window, "requestAnimationFrame").mockReturnValue(1);
    const analyser = fakeAnalyser();
    const { rerender } = render(<SpectrumView analyser={analyser} playing={false} />);
    expect(frame).not.toHaveBeenCalled();
    rerender(<SpectrumView analyser={analyser} playing />);
    expect(frame).toHaveBeenCalledTimes(1);
  });
});
