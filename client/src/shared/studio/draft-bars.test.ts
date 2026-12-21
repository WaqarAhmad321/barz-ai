import { describe, expect, it } from "vitest";
import type { Draft } from "@barz/shared";
import {
  barIdAtSeconds,
  barSeconds,
  barStartSeconds,
  filledBarCount,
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

describe("barStartSeconds", () => {
  // 120 BPM: two seconds a bar.
  const draft = draftOf(["a", "b"], [], ["c", "d"]);

  it("puts bar 1 at zero and each later bar one bar length on", () => {
    expect(barStartSeconds(draft, "s0b0", 120)).toBe(0);
    expect(barStartSeconds(draft, "s0b1", 120)).toBe(2);
  });

  it("counts an empty section's placeholder bar, as the timeline draws it", () => {
    expect(barStartSeconds(draft, "s2b0", 120)).toBe(6);
    expect(barStartSeconds(draft, "s2b1", 120)).toBe(8);
  });

  it("follows the beat's BPM", () => {
    expect(barStartSeconds(draft, "s0b1", 90)).toBeCloseTo((60 / 90) * 4, 9);
  });

  it("is null without a BPM or for an unknown bar", () => {
    expect(barStartSeconds(draft, "s0b1", null)).toBeNull();
    expect(barStartSeconds(draft, "s0b1", 0)).toBeNull();
    expect(barStartSeconds(draft, "missing", 120)).toBeNull();
  });
});

describe("barIdAtSeconds", () => {
  const draft = draftOf(["a", "b"], [], ["c", "d"]);

  it("finds the bar whose span holds the time", () => {
    expect(barIdAtSeconds(draft, 0, 120)).toBe("s0b0");
    expect(barIdAtSeconds(draft, 1.99, 120)).toBe("s0b0");
    expect(barIdAtSeconds(draft, 2, 120)).toBe("s0b1");
    expect(barIdAtSeconds(draft, 7.5, 120)).toBe("s2b0");
    expect(barIdAtSeconds(draft, 9.9, 120)).toBe("s2b1");
  });

  it("highlights nothing on an empty section's placeholder or past the last bar", () => {
    expect(barIdAtSeconds(draft, 4.5, 120)).toBeNull();
    expect(barIdAtSeconds(draft, 10, 120)).toBeNull();
  });

  it("agrees with barStartSeconds for every bar", () => {
    for (const id of ["s0b0", "s0b1", "s2b0", "s2b1"]) {
      expect(barIdAtSeconds(draft, barStartSeconds(draft, id, 92) ?? -1, 92)).toBe(id);
    }
  });

  it("is null without a BPM or before zero", () => {
    expect(barIdAtSeconds(draft, 1, null)).toBeNull();
    expect(barIdAtSeconds(draft, -1, 120)).toBeNull();
  });
});

describe("sectionLoopAt", () => {
  // 120 BPM: a bar is 2 seconds.
  const draft = draftOf(["a", "b", "c", "d"], ["e", "f"]);

  it("loops the section under the playhead, on bar lines", () => {
    expect(sectionLoopAt(draft, 9.5, 120)).toEqual({ section_index: 1, start: 8, end: 12 });
    expect(sectionLoopAt(draft, 0, 120)).toEqual({ section_index: 0, start: 0, end: 8 });
  });

  it("takes the last section when the playhead is past every section", () => {
    expect(sectionLoopAt(draft, 40, 120)).toEqual({ section_index: 1, start: 8, end: 12 });
  });

  it("has no loop without a BPM or without sections", () => {
    expect(sectionLoopAt(draft, 3, null)).toBeNull();
    expect(sectionLoopAt({ sections: [] }, 3, 120)).toBeNull();
  });
});
