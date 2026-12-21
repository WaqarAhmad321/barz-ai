import { describe, expect, it } from "vitest";
import { analyzeLyrics } from "@barz/shared/engine";
import { flowStrip } from "./flow-strip";

const draft = {
  sections: [
    {
      id: "hook",
      type: "hook" as const,
      label: "",
      bars: [
        { id: "b1", text: "Gira tha jab, koi na bana mera yaar" },
        { id: "b2", text: "Aaj wohi log kehte, bhai tu toh hai star" },
      ],
    },
    { id: "empty", type: "verse" as const, label: "", bars: [{ id: "b3", text: "  " }] },
    {
      id: "verse",
      type: "verse" as const,
      label: "",
      bars: [
        { id: "b4", text: "Phone pe phone, har taraf unka shor" },
        { id: "b5", text: "Main wohi hoon, bas mic pe thoda aur zor" },
      ],
    },
  ],
};

describe("flowStrip", () => {
  const strip = flowStrip(analyzeLyrics(draft));

  it("has a column per written bar, in draft order, with its syllables", () => {
    expect(strip.bars.map((bar) => bar.id)).toEqual(["b1", "b2", "b4", "b5"]);
    expect(strip.bars.every((bar) => bar.syllables > 0)).toBe(true);
    expect(strip.min_syllables).toBe(Math.min(...strip.bars.map((bar) => bar.syllables)));
    expect(strip.max_syllables).toBe(Math.max(...strip.bars.map((bar) => bar.syllables)));
  });

  it("gives the scheme per written section, skipping empty ones", () => {
    expect(strip.scheme).toEqual(["AA", "BB"]);
  });

  it("colours a rhyming bar by its family's slot", () => {
    const [first, second] = strip.bars;
    expect(first?.slot).not.toBeNull();
    expect(first?.slot).toBe(second?.slot);
  });

  it("is empty for a blank draft", () => {
    const blank = flowStrip(analyzeLyrics({ sections: [] }));
    expect(blank).toEqual({ bars: [], scheme: [], min_syllables: 0, max_syllables: 0 });
  });
});
