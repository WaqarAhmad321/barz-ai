import { describe, expect, it } from "vitest";
import type { Draft } from "@barz/shared";
import {
  barClock,
  barIdAtSeconds,
  barSeconds,
  barStartSeconds,
  filledBarCount,
  musicalBarAt,
  sectionBlocks,
  sectionLoopAt,
} from "./draft-bars";

function draftOf(...sections: string[][]): Draft {
  return {
    sections: sections.map((bars, index) => ({
      id: `s${String(index)}`,
      type: "verse",
      label: "",
      bars: bars.map((text, barIndex) => ({ id: `s${String(index)}b${String(barIndex)}`, text })),
    })),
  };
}

describe("filledBarCount", () => {
  it("counts bars with any non-space character, in every section", () => {
    const draft = draftOf(["Ammi kehti naukri pakki", "   ", ""], ["raat", "ہم"]);
    expect(filledBarCount(draft)).toBe(3);
  });

  it("is zero for an empty draft", () => {
    expect(filledBarCount({ sections: [] })).toBe(0);
  });
});

describe("sectionBlocks", () => {
  it("lays sections end to end from bar 1", () => {
    const blocks = sectionBlocks(draftOf(["a", "b", "c", "d"], ["e", "f"]));
    expect(blocks.map((block) => [block.start_bar, block.bars])).toEqual([
      [0, 4],
      [4, 2],
    ]);
  });

  it("gives an empty section one bar and marks blank ones unwritten", () => {
    const blocks = sectionBlocks(draftOf([], ["  ", ""], ["line"]));
    expect(blocks.map((block) => [block.start_bar, block.bars, block.written])).toEqual([
      [0, 1, false],
      [1, 2, false],
      [3, 1, true],
    ]);
  });
});

describe("barSeconds", () => {
  it("makes a 4/4 bar at 120 BPM two seconds", () => {
    expect(barSeconds(120)).toBe(2);
  });
});

// 120 BPM from 0 s: two seconds a bar.
const at120 = barClock(120, null);

describe("barClock", () => {
  it("puts bar 1 on the beat's first detected downbeat", () => {
    expect(barClock(120, [750, 2750])).toEqual({ bpm: 120, origin_seconds: 0.75 });
  });

  it("starts at 0 s while the beat has no downbeats", () => {
    expect(barClock(92, null)).toEqual({ bpm: 92, origin_seconds: 0 });
    expect(barClock(92, [])).toEqual({ bpm: 92, origin_seconds: 0 });
  });

  it("is null without a usable BPM", () => {
    expect(barClock(null, [500])).toBeNull();
    expect(barClock(0, [500])).toBeNull();
    expect(barClock(Number.NaN, null)).toBeNull();
  });
});

describe("musicalBarAt", () => {
  it("counts bars from the clock's origin, negative in the pickup", () => {
    const clock = barClock(120, [500]);
    expect(clock).not.toBeNull();
    if (clock === null) return;
    expect(musicalBarAt(clock, 0.2)).toBe(-1);
    expect(musicalBarAt(clock, 0.5)).toBe(0);
    expect(musicalBarAt(clock, 2.49)).toBe(0);
    expect(musicalBarAt(clock, 2.5)).toBe(1);
  });
});

describe("barStartSeconds", () => {
  const draft = draftOf(["a", "b"], [], ["c", "d"]);

  it("puts bar 1 at zero and each later bar one bar length on", () => {
    expect(barStartSeconds(draft, "s0b0", at120)).toBe(0);
    expect(barStartSeconds(draft, "s0b1", at120)).toBe(2);
  });

  it("counts an empty section's placeholder bar, as the timeline draws it", () => {
    expect(barStartSeconds(draft, "s2b0", at120)).toBe(6);
    expect(barStartSeconds(draft, "s2b1", at120)).toBe(8);
  });

  it("follows the beat's BPM", () => {
    expect(barStartSeconds(draft, "s0b1", barClock(90, null))).toBeCloseTo((60 / 90) * 4, 9);
  });

  it("starts bar 1 on the first downbeat, where the booth starts a take", () => {
    const clock = barClock(120, [750, 2750, 4750]);
    expect(barStartSeconds(draft, "s0b0", clock)).toBe(0.75);
    expect(barStartSeconds(draft, "s0b1", clock)).toBe(2.75);
  });

  it("is null without a clock or for an unknown bar", () => {
    expect(barStartSeconds(draft, "s0b1", null)).toBeNull();
    expect(barStartSeconds(draft, "missing", at120)).toBeNull();
  });
});

describe("barIdAtSeconds", () => {
  const draft = draftOf(["a", "b"], [], ["c", "d"]);

  it("finds the bar whose span holds the time", () => {
    expect(barIdAtSeconds(draft, 0, at120)).toBe("s0b0");
    expect(barIdAtSeconds(draft, 1.99, at120)).toBe("s0b0");
    expect(barIdAtSeconds(draft, 2, at120)).toBe("s0b1");
    expect(barIdAtSeconds(draft, 7.5, at120)).toBe("s2b0");
    expect(barIdAtSeconds(draft, 9.9, at120)).toBe("s2b1");
  });

  it("highlights nothing on an empty section's placeholder or past the last bar", () => {
    expect(barIdAtSeconds(draft, 4.5, at120)).toBeNull();
    expect(barIdAtSeconds(draft, 10, at120)).toBeNull();
  });

  it("agrees with barStartSeconds for every bar, with and without a pickup", () => {
    for (const clock of [barClock(92, null), barClock(92, [1300])]) {
      for (const id of ["s0b0", "s0b1", "s2b0", "s2b1"]) {
        expect(barIdAtSeconds(draft, barStartSeconds(draft, id, clock) ?? -1, clock)).toBe(id);
      }
    }
  });

  it("is null without a clock, before zero, or in the pickup before bar 1", () => {
    expect(barIdAtSeconds(draft, 1, null)).toBeNull();
    expect(barIdAtSeconds(draft, -1, at120)).toBeNull();
    expect(barIdAtSeconds(draft, 0.4, barClock(120, [500]))).toBeNull();
  });
});

describe("sectionLoopAt", () => {
  const draft = draftOf(["a", "b", "c", "d"], ["e", "f"]);

  it("loops the section under the playhead, on bar lines", () => {
    expect(sectionLoopAt(draft, 9.5, at120)).toEqual({ section_index: 1, start: 8, end: 12 });
    expect(sectionLoopAt(draft, 0, at120)).toEqual({ section_index: 0, start: 0, end: 8 });
  });

  it("puts the loop on the bars counted from the first downbeat", () => {
    expect(sectionLoopAt(draft, 9.5, barClock(120, [1000]))).toEqual({
      section_index: 1,
      start: 9,
      end: 13,
    });
  });

  it("takes the last section when the playhead is past every section", () => {
    expect(sectionLoopAt(draft, 40, at120)).toEqual({ section_index: 1, start: 8, end: 12 });
  });

  it("has no loop without a clock or without sections", () => {
    expect(sectionLoopAt(draft, 3, null)).toBeNull();
    expect(sectionLoopAt({ sections: [] }, 3, at120)).toBeNull();
  });
});
