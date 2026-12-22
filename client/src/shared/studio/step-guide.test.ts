import { describe, expect, it } from "vitest";
import { stepGuide, type GuideFacts } from "./step-guide";
import { STUDIO_STEP_IDS } from "./studio-steps";

const READY: GuideFacts = { beat_title: "Raat Ki Shift", has_main_take: true, has_mix: true };
const EMPTY: GuideFacts = { beat_title: null, has_main_take: false, has_mix: false };

describe("stepGuide", () => {
  it("says on Record what the artist raps over and where voice and beat meet", () => {
    expect(stepGuide("record", READY)).toBe(
      "You're rapping over Raat Ki Shift. Your voice is saved on its own; the two are blended in Mix.",
    );
    expect(stepGuide("record", EMPTY)).toMatch(/without a beat/u);
  });

  it("names what a step still needs", () => {
    expect(stepGuide("mix", EMPTY)).toMatch(/Record a main take first/u);
    expect(stepGuide("release", EMPTY)).toMatch(/Render a mix first/u);
  });

  it("has a line for every step", () => {
    for (const step of STUDIO_STEP_IDS) {
      expect(stepGuide(step, READY).length).toBeGreaterThan(0);
    }
  });
});
