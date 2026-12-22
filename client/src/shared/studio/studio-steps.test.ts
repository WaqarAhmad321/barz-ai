import { describe, expect, it } from "vitest";
import {
  isStepPage,
  pageHasOwnPlayer,
  STEP_KEY_RANGE,
  stepAtPath,
  STUDIO_STEPS,
  studioPath,
} from "./studio-steps";

const SONG = "/songs/65f1c0ffee0123456789abcd";

describe("stepAtPath", () => {
  it("maps each studio page to its step", () => {
    expect(stepAtPath(`${SONG}/beat`)).toBe("beat");
    expect(stepAtPath(`${SONG}/write`)).toBe("write");
    expect(stepAtPath(`${SONG}/record`)).toBe("record");
    expect(stepAtPath(`${SONG}/record/takes/abc/analysis`)).toBe("record");
    expect(stepAtPath(`${SONG}/stems`)).toBe("stems");
    expect(stepAtPath(`${SONG}/mix`)).toBe("mix");
    expect(stepAtPath(`${SONG}/release`)).toBe("release");
  });

  it("puts History and pages outside a song on no step", () => {
    expect(stepAtPath(`${SONG}/history`)).toBeNull();
    expect(stepAtPath(SONG)).toBeNull();
    expect(stepAtPath("/beats")).toBeNull();
  });
});

describe("isStepPage", () => {
  it("is true on a step's own page only", () => {
    expect(isStepPage(`${SONG}/mix`)).toBe(true);
    expect(isStepPage(`${SONG}/record/takes/abc`)).toBe(false);
    expect(isStepPage(`${SONG}/history`)).toBe(false);
  });
});

describe("STUDIO_STEPS", () => {
  it("numbers the steps in order and names the range the hints show", () => {
    const keys = STUDIO_STEPS.flatMap((step) => (step.key === null ? [] : [step.key]));
    expect(keys).toEqual(["1", "2", "3", "4", "5", "6"]);
    expect(STEP_KEY_RANGE).toEqual([keys[0], keys.at(-1)]);
  });
});

describe("pageHasOwnPlayer", () => {
  it("is true for the record child pages, which still run their own transport", () => {
    expect(pageHasOwnPlayer(`${SONG}/record/ab`)).toBe(true);
    expect(pageHasOwnPlayer(`${SONG}/record/takes/abc`)).toBe(true);
  });

  it("is true on Beat, which plays the beat with its click", () => {
    expect(pageHasOwnPlayer(`${SONG}/beat`)).toBe(true);
  });

  it("is true on Release, which auditions the master against the mix", () => {
    expect(pageHasOwnPlayer(`${SONG}/release`)).toBe(true);
  });

  it("is false where the studio's transport plays", () => {
    expect(pageHasOwnPlayer(`${SONG}/write`)).toBe(false);
    expect(pageHasOwnPlayer(`${SONG}/record`)).toBe(false);
    expect(pageHasOwnPlayer(`${SONG}/record/new`)).toBe(false);
    expect(pageHasOwnPlayer(`${SONG}/stems`)).toBe(false);
    expect(pageHasOwnPlayer(`${SONG}/mix`)).toBe(false);
    expect(pageHasOwnPlayer(`${SONG}/history`)).toBe(false);
  });
});

describe("studioPath", () => {
  it("builds the step's address", () => {
    expect(studioPath("65f1c0ffee0123456789abcd", "stems")).toBe(`${SONG}/stems`);
  });
});
