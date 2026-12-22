import { fireEvent, render, screen } from "@testing-library/react";
import { useState } from "react";
import { describe, expect, it, vi } from "vitest";
import { Fader } from "./fader";
import { ResizablePanel } from "./resizable-panel";

function Strip({ onMove }: { readonly onMove: (value: number) => void }) {
  const [value, setValue] = useState(-6);
  return (
    <Fader
      label="Main fader"
      value={value}
      min={-60}
      max={12}
      step={0.5}
      dragStep={0.1}
      defaultValue={0}
      format={(db) => `${String(db)} dB`}
      onValueChange={(next) => {
        setValue(next);
        onMove(next);
      }}
    />
  );
}

describe("Fader", () => {
  it("steps with the arrows and goes back to its default on a double-click", () => {
    const onMove = vi.fn();
    render(<Strip onMove={onMove} />);
    const fader = screen.getByRole("slider", { name: "Main fader" });
    fireEvent.keyDown(fader, { key: "ArrowUp" });
    fireEvent.keyDown(fader, { key: "ArrowUp" });
    expect(fader).toHaveAttribute("aria-valuenow", "-5");
    fireEvent.doubleClick(fader);
    expect(fader).toHaveAttribute("aria-valuenow", "0");
    expect(onMove.mock.calls).toEqual([[-5.5], [-5], [0]]);
  });
});

describe("ResizablePanel", () => {
  it("resizes by keyboard inside its limits and resets on a double-click", () => {
    function Panel() {
      const [size, setSize] = useState(300);
      return (
        <ResizablePanel
          label="Console"
          resizeLabel="Resize the console"
          edge="top"
          size={size}
          defaultSize={300}
          min={240}
          max={() => 500}
          onSizeChange={setSize}
        >
          strips
        </ResizablePanel>
      );
    }
    render(<Panel />);
    const edge = screen.getByRole("separator", { name: "Resize the console" });
    fireEvent.keyDown(edge, { key: "ArrowUp" });
    expect(edge).toHaveAttribute("aria-valuenow", "324");
    fireEvent.keyDown(edge, { key: "End" });
    expect(edge).toHaveAttribute("aria-valuenow", "500");
    fireEvent.keyDown(edge, { key: "Home" });
    expect(edge).toHaveAttribute("aria-valuenow", "240");
    fireEvent.doubleClick(edge);
    expect(edge).toHaveAttribute("aria-valuenow", "300");
  });
});
