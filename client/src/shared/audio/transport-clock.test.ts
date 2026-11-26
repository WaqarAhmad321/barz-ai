import { describe, expect, it } from "vitest";
import { catchUpStart, positionAt, scheduleSource, timelineDuration } from "./transport-clock";

describe("transport clock", () => {
  it("advances with the context clock", () => {
    const clock = { contextStart: 10, positionAtStart: 2, loop: null };
    expect(positionAt(9, clock)).toBe(2);
    expect(positionAt(11.5, clock)).toBe(3.5);
  });

  it("wraps inside a loop region", () => {
    const clock = { contextStart: 0, positionAtStart: 1, loop: { start: 1, end: 3 } };
    expect(positionAt(1.5, clock)).toBe(2.5);
    expect(positionAt(2, clock)).toBe(1);
    expect(positionAt(5.5, clock)).toBe(2.5);
  });

  it("ignores a loop that the playhead already passed", () => {
    const clock = { contextStart: 0, positionAtStart: 5, loop: { start: 1, end: 3 } };
    expect(positionAt(1, clock)).toBe(6);
  });

  it("starts a source mid-way when the playhead is inside it", () => {
    expect(scheduleSource({ offset_seconds: 1, duration_seconds: 10 }, 4, 100)).toEqual({
      when: 100,
      offset: 3,
      duration: 7,
    });
  });

  it("schedules a source that starts later in the future", () => {
    expect(scheduleSource({ offset_seconds: 6, duration_seconds: 2 }, 4, 100)).toEqual({
      when: 102,
      offset: 0,
      duration: 2,
    });
  });

  it("skips a source that has already ended and cuts at a loop end", () => {
    expect(scheduleSource({ offset_seconds: 0, duration_seconds: 3 }, 4, 100)).toBeNull();
    expect(scheduleSource({ offset_seconds: 8, duration_seconds: 30 }, 0, 100, 4)).toBeNull();
    expect(scheduleSource({ offset_seconds: 0, duration_seconds: 10 }, 1, 100, 3)).toEqual({
      when: 100,
      offset: 1,
      duration: 2,
    });
  });

  it("measures the timeline by its latest ending source", () => {
    expect(
      timelineDuration([
        { offset_seconds: 0, duration_seconds: 180 },
        { offset_seconds: 12, duration_seconds: 175 },
      ]),
    ).toBe(187);
  });
});

describe("catchUpStart", () => {
  const start = { when: 4.05, offset: 0, duration: 4 };

  it("leaves a start that is still ahead alone", () => {
    expect(catchUpStart(start, 4)).toEqual(start);
  });

  it("moves a late start to now, further in and shorter", () => {
    const late = catchUpStart(start, 4.55);
    expect(late?.when).toBeCloseTo(4.55);
    expect(late?.offset).toBeCloseTo(0.5);
    expect(late?.duration).toBeCloseTo(3.5);
  });

  it("drops a start whose whole window has passed", () => {
    expect(catchUpStart(start, 8.05)).toBeNull();
  });
});
