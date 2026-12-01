import { fireEvent, render, screen } from "@testing-library/react";
import { describe, expect, it, vi } from "vitest";
import { sampleAnalysis } from "../../../../test/take-analysis-sample";
import { DeliveryMap } from "./delivery-map";
import { MetricCards } from "./metric-cards";

const analysis = sampleAnalysis;

const beats = Array.from({ length: 10 }, (_, index) => index * 500);

describe("delivery map", () => {
  it("names each bar's timing in words and moves between bars with the arrow keys", () => {
    const onSelect = vi.fn();
    const onOpen = vi.fn();
    render(
      <DeliveryMap
        analysis={analysis}
        beats={beats}
        offsetMs={0}
        selected={0}
        onSelect={onSelect}
        onOpen={onOpen}
      />,
    );
    const first = screen.getByRole("button", { name: "Bar 1: In the pocket. In the pocket." });
    const second = screen.getByRole("button", {
      name: "Bar 2: Rushed. Rushed, about 80 ms early.",
    });
    fireEvent.keyDown(first, { key: "ArrowDown" });
    expect(onSelect).toHaveBeenCalledWith(1);
    fireEvent.click(second);
    expect(onOpen).toHaveBeenCalledWith(1);
  });
});

describe("metric cards", () => {
  it("explains each number with what it measures and its limits", () => {
    render(<MetricCards analysis={analysis} />);
    expect(
      screen.getByText(
        "You sit laid back, about 12 ms behind the grid, with 86% of words in your pocket.",
      ),
    ).toBeInTheDocument();
    expect(screen.getByText("1 of 2 bars drift from your pocket.")).toBeInTheDocument();
    expect(screen.getByText("1 word may be hard for a listener to catch.")).toBeInTheDocument();
    expect(screen.getByText("Worth a look: plosives.")).toBeInTheDocument();
    expect(screen.getAllByText("What this measures").length).toBeGreaterThan(5);
    expect(screen.getAllByText("Limits").length).toBeGreaterThan(5);
  });
});
