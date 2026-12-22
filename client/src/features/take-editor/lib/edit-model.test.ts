import { describe, expect, it } from "vitest";
import { bouncePlan, bounceWindow, CROSSFADE_SAMPLES, dbToGain, FADE_SAMPLES } from "./bounce-plan";
import { commit, redo, startHistory, undo } from "./edit-history";
import {
  createEdit,
  deleteRegion,
  duplicateRegion,
  findRegion,
  inTimeOrder,
  movedBy,
  moveRegion,
  setRegionGain,
  splitRegion,
  toggleRegionMute,
  topRegionAt,
  trimEnd,
  trimStart,
  type Edit,
} from "./edit-model";

const SECOND = 48_000;
const TAKE_START = 2 * SECOND;

function opened(): Edit {
  return createEdit({ start: TAKE_START, length: 10 * SECOND }, { start: 0, end: 30 * SECOND });
}

function split(edit: Edit, id: number, at: number): Edit {
  const result = splitRegion(edit, id, at);
  if (result === null) {
    throw new Error("The split was refused.");
  }
  return result.edit;
}

// Region 1 is 2–5 s, region 2 is 5–8 s, region 3 is 8–12 s.
function inThree(): Edit {
  return split(split(opened(), 1, 5 * SECOND), 2, 8 * SECOND);
}

function spans(edit: Edit): number[][] {
  return inTimeOrder(edit).map(({ start, source, length }) => [
    start / SECOND,
    source / SECOND,
    length / SECOND,
  ]);
}

describe("the edit model", () => {
  it("splits a region at a sample and keeps both sides where they were recorded", () => {
    expect(spans(inThree())).toEqual([
      [2, 0, 3],
      [5, 3, 3],
      [8, 6, 4],
    ]);
    for (const region of inThree().regions) {
      expect(movedBy(inThree(), region)).toBe(0);
    }
  });

  it("refuses a split outside the region or too close to its edge", () => {
    expect(splitRegion(opened(), 1, SECOND)).toBeNull();
    expect(splitRegion(opened(), 1, TAKE_START + 10)).toBeNull();
    expect(splitRegion(opened(), 9, 5 * SECOND)).toBeNull();
  });

  it("moves a region, reports the shift and puts it on top", () => {
    const moved = moveRegion(inThree(), 2, 5 * SECOND - 4800);
    const region = findRegion(moved, 2);
    expect(region === null ? null : movedBy(moved, region)).toBe(-4800);
    expect(moved.regions.at(-1)?.id).toBe(2);
    expect(topRegionAt(moved, 5 * SECOND - 100)?.id).toBe(2);
  });

  it("keeps a moved region on the timeline", () => {
    expect(findRegion(moveRegion(inThree(), 2, -SECOND), 2)?.start).toBe(0);
    expect(findRegion(moveRegion(inThree(), 2, 99 * SECOND), 2)?.start).toBe(27 * SECOND);
  });

  it("trims without moving the audio, and gives trimmed audio back up to the take's ends", () => {
    const trimmed = trimEnd(trimStart(inThree(), 2, 5.5 * SECOND), 2, 7 * SECOND);
    expect(spans(trimmed)[1]).toEqual([5.5, 3.5, 1.5]);
    const wide = trimEnd(trimStart(trimmed, 2, 0), 2, 29 * SECOND);
    expect(findRegion(wide, 2)).toMatchObject({
      start: TAKE_START,
      source: 0,
      length: 10 * SECOND,
    });
  });

  it("duplicates right after the original, and refuses when there is no room", () => {
    const copied = duplicateRegion(inThree(), 3);
    expect(copied === null ? null : findRegion(copied.edit, copied.copy_id)).toMatchObject({
      start: 12 * SECOND,
      source: 6 * SECOND,
      length: 4 * SECOND,
    });
    const last = moveRegion(inThree(), 3, 99 * SECOND);
    expect(duplicateRegion(last, 3)).toBeNull();
  });

  it("returns the same edit when nothing changes, so undo has no empty steps", () => {
    const edit = inThree();
    expect(moveRegion(edit, 2, 5 * SECOND)).toBe(edit);
    expect(setRegionGain(edit, 2, 0)).toBe(edit);
    expect(deleteRegion(edit, 9)).toBe(edit);
    expect(commit(startHistory(edit), edit).past).toHaveLength(0);
  });

  it("undoes and redoes, and drops the redo steps after a new edit", () => {
    const first = opened();
    const second = split(first, 1, 5 * SECOND);
    const third = deleteRegion(second, 2);
    const done = commit(commit(startHistory(first), second), third);
    const back = undo(undo(done));
    expect(back.present).toBe(first);
    expect(undo(back)).toBe(back);
    expect(redo(redo(back)).present).toBe(third);
    expect(redo(commit(back, third)).present).toBe(third);
  });
});

describe("the bounce plan", () => {
  it("plays an unmoved split as one unbroken piece", () => {
    expect(bouncePlan(inThree())).toEqual([
      {
        start: TAKE_START,
        source: 0,
        length: 10 * SECOND,
        gain: 1,
        fade_in: FADE_SAMPLES,
        fade_out: FADE_SAMPLES,
      },
    ]);
  });

  it("leaves a deleted region silent and fades both sides of the hole", () => {
    const plan = bouncePlan(deleteRegion(inThree(), 2));
    expect(plan.map(({ start, length }) => [start, start + length])).toEqual([
      [2 * SECOND, 5 * SECOND],
      [8 * SECOND, 12 * SECOND],
    ]);
    expect(plan[0]?.fade_out).toBe(FADE_SAMPLES);
    expect(plan[1]?.fade_in).toBe(FADE_SAMPLES);
  });

  it("lets the region moved last win, crossfading out of the one it covers", () => {
    const plan = bouncePlan(moveRegion(inThree(), 2, 4 * SECOND));
    const [before, moved, after] = plan;
    expect(moved).toMatchObject({ start: 4 * SECOND, source: 3 * SECOND, length: 3 * SECOND });
    expect(before?.start).toBe(2 * SECOND);
    expect((before?.start ?? 0) + (before?.length ?? 0)).toBe(4 * SECOND + CROSSFADE_SAMPLES);
    expect(before?.fade_out).toBe(CROSSFADE_SAMPLES);
    expect(moved?.fade_in).toBe(CROSSFADE_SAMPLES);
    expect(after).toMatchObject({ start: 8 * SECOND, fade_in: FADE_SAMPLES });
  });

  it("brings a covered region back after the one on top of it ends", () => {
    const short = trimEnd(inThree(), 2, 6 * SECOND);
    const plan = bouncePlan(moveRegion(short, 2, 9 * SECOND));
    expect(plan.map(({ start, source }) => [start, source])).toEqual([
      [2 * SECOND, 0],
      [8 * SECOND, 6 * SECOND],
      [9 * SECOND, 3 * SECOND],
      [10 * SECOND - CROSSFADE_SAMPLES, 8 * SECOND - CROSSFADE_SAMPLES],
    ]);
  });

  it("crossfades a gain change on an unmoved cut instead of dipping to silence", () => {
    const plan = bouncePlan(setRegionGain(split(opened(), 1, 5 * SECOND), 2, -6));
    expect(plan).toHaveLength(2);
    expect(plan[0]?.length).toBe(3 * SECOND + CROSSFADE_SAMPLES);
    expect(plan[1]).toMatchObject({ gain: dbToGain(-6), fade_in: CROSSFADE_SAMPLES });
  });

  it("silences a muted region and hides nothing under it", () => {
    const over = moveRegion(inThree(), 2, 3 * SECOND);
    const plan = bouncePlan(toggleRegionMute(over, 2));
    expect(plan.map(({ start, length }) => [start, start + length])).toEqual([
      [2 * SECOND, 5 * SECOND],
      [8 * SECOND, 12 * SECOND],
    ]);
  });

  it("saves the whole original span even when its ends are cut, starting on a millisecond", () => {
    const ends = deleteRegion(deleteRegion(inThree(), 1), 3);
    expect(bounceWindow(ends, TAKE_START, 48)).toEqual({ start: TAKE_START, length: 10 * SECOND });
    const early = moveRegion(inThree(), 1, SECOND + 7);
    expect(bounceWindow(early, TAKE_START, 48).start).toBe(SECOND);
    expect(bounceWindow(opened(), 0, 48)).toEqual({ start: 0, length: 12 * SECOND });
    const late = moveRegion(inThree(), 3, 20 * SECOND);
    expect(bounceWindow(late, TAKE_START, 48).length).toBe(22 * SECOND);
  });
});
