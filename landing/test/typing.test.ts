import { describe, expect, it } from "vitest";
import { firstFrame, HOLD_MS, nextFrame, visibleBars, type ExampleTrack } from "../src/lib/typing";

const bar = (text: string) => ({ text, marks: [], syllables: 1, rhymingWords: [] });
const tracks: ExampleTrack[] = [
  { text: "ab", steps: [{ at: 2, bars: [bar("ab")] }] },
  { text: "c", steps: [{ at: 1, bars: [bar("c")] }] },
];

describe("hero typing examples", () => {
  it("starts on the first example fully typed", () => {
    expect(firstFrame(tracks)).toEqual({
      example: 0,
      characters: 2,
      phase: "hold",
      finalRound: false,
    });
  });

  it("plays each example once and stops on the first one", () => {
    let frame = firstFrame(tracks);
    const seen: string[] = [];
    for (let guard = 0; guard < 100; guard += 1) {
      const step = nextFrame(frame, tracks);
      if (!step) break;
      if (frame.phase === "hold") expect(step.delayMs).toBe(HOLD_MS);
      frame = step.frame;
      seen.push(`${String(frame.example)}:${String(frame.characters)}:${frame.phase}`);
    }
    expect(frame).toMatchObject({ example: 0, characters: 2, phase: "done" });
    expect(seen).toContain("1:1:type");
    expect(nextFrame(frame, tracks)).toBeNull();
  });

  it("shows only marks inside the typed text", () => {
    const track: ExampleTrack = {
      text: "yaar star",
      steps: [
        {
          at: 9,
          bars: [
            {
              text: "yaar star",
              marks: [
                { start: 0, end: 4, slot: 1, internal: false },
                { start: 5, end: 9, slot: 1, internal: false },
              ],
              syllables: 2,
              rhymingWords: ["yaar", "star"],
            },
          ],
        },
      ],
    };
    expect(visibleBars(track, 9)[0]?.bar?.marks).toHaveLength(2);
    expect(visibleBars(track, 7)[0]?.bar).toBeNull();
  });
});
