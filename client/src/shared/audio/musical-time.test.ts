import { describe, expect, it } from "vitest";
import {
  formatClock,
  formatDuration,
  formatMusicalPosition,
  fromMusicalPosition,
  rulerTicks,
  snapToBeat,
  toMusicalPosition,
} from "./musical-time";

describe("musical time", () => {
  it("turns seconds into bars, beats and ticks at a tempo", () => {
    expect(formatMusicalPosition(toMusicalPosition(0, { bpm: 120 }))).toBe("001.1.1");
    expect(formatMusicalPosition(toMusicalPosition(0.5, { bpm: 120 }))).toBe("001.2.1");
    expect(formatMusicalPosition(toMusicalPosition(2, { bpm: 120 }))).toBe("002.1.1");
    expect(formatMusicalPosition(toMusicalPosition(2.625, { bpm: 120 }))).toBe("002.2.2");
    expect(formatMusicalPosition(toMusicalPosition(-3, { bpm: 92 }))).toBe("001.1.1");
  });

  it("lands exactly on bar lines despite float error", () => {
    const barSeconds = (60 / 92) * 4;
    expect(toMusicalPosition(barSeconds * 3, { bpm: 92 })).toEqual({ bar: 4, beat: 1, tick: 1 });
    expect(fromMusicalPosition({ bar: 4, beat: 1, tick: 1 }, { bpm: 92 })).toBeCloseTo(
      barSeconds * 3,
    );
  });

  it("formats the clock as mm:ss.t and durations as m:ss", () => {
    expect(formatClock(0)).toBe("00:00.0");
    expect(formatClock(12.46)).toBe("00:12.4");
    expect(formatClock(200)).toBe("03:20.0");
    expect(formatDuration(200)).toBe("3:20");
    expect(formatDuration(-1)).toBe("0:00");
  });

  it("snaps to the nearest beat", () => {
    expect(snapToBeat(0.74, 120)).toBe(0.5);
    expect(snapToBeat(0.76, 120)).toBe(1);
  });

  it("draws bar numbers with beat ticks when there is room", () => {
    const ticks = rulerTicks({ startSeconds: 0, endSeconds: 4, pixelsPerSecond: 100, bpm: 120 });
    expect(ticks.filter((tick) => tick.kind === "bar").map((tick) => tick.label)).toEqual([
      "1",
      "2",
      "3",
    ]);
    expect(ticks.filter((tick) => tick.kind === "beat")).toHaveLength(6);
  });

  it("drops beat ticks and thins labels when zoomed out", () => {
    const ticks = rulerTicks({ startSeconds: 0, endSeconds: 60, pixelsPerSecond: 2, bpm: 120 });
    expect(ticks.some((tick) => tick.kind === "beat")).toBe(false);
    const labels = ticks.filter((tick) => tick.label !== null).map((tick) => tick.label);
    expect(labels).toEqual(["1", "17"]);
  });

  it("numbers bars from the origin and leaves the pickup unnumbered", () => {
    const ticks = rulerTicks({
      startSeconds: 0,
      endSeconds: 4,
      pixelsPerSecond: 100,
      bpm: 120,
      originSeconds: 0.75,
    });
    const bars = ticks.filter((tick) => tick.kind === "bar");
    expect(bars.map((tick) => [tick.seconds, tick.label])).toEqual([
      [0.75, "1"],
      [2.75, "2"],
    ]);
    expect(ticks.filter((tick) => tick.seconds < 0.75).map((tick) => tick.seconds)).toEqual([
      0.25,
    ]);
  });

  it("uses mm:ss marks without a tempo", () => {
    const ticks = rulerTicks({ startSeconds: 0, endSeconds: 30, pixelsPerSecond: 10, bpm: null });
    expect(ticks.map((tick) => tick.label)).toEqual([
      "0:00",
      "0:05",
      "0:10",
      "0:15",
      "0:20",
      "0:25",
      "0:30",
    ]);
  });
});
