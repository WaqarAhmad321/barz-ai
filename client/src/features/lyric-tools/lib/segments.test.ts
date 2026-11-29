import type { RhymeMark } from "@barz/shared/engine";
import { describe, expect, it } from "vitest";
import { barSegments } from "./segments";

function mark(tail_start: number, tail_end: number, slot = 1): RhymeMark {
  return { token_index: 0, family_id: "aa|r", role: "end", slot, tail_start, tail_end };
}

describe("barSegments", () => {
  it("splits plain text and the rhyming tail", () => {
    expect(barSegments("mera yaar", [mark(6, 9)])).toEqual([
      { text: "mera y", mark: null },
      { text: "aar", mark: { slot: 1, role: "end", family_id: "aa|r" } },
    ]);
  });

  it("keeps the first of overlapping marks and drops marks past the text", () => {
    const segments = barSegments("dil ki baat", [mark(8, 11), mark(9, 11, 2), mark(20, 25)]);
    expect(segments.map((s) => [s.text, s.mark?.slot ?? null])).toEqual([
      ["dil ki b", null],
      ["aat", 1],
    ]);
  });

  it("returns the whole bar when nothing rhymes", () => {
    expect(barSegments("koi rhyme nahi", [])).toEqual([{ text: "koi rhyme nahi", mark: null }]);
  });
});
