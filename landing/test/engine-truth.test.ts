import { createEngine } from "@barz/shared/engine";
import { describe, expect, it } from "vitest";
import { hero, verse } from "../src/content/home";
import type { AnalyzedBar } from "../src/lib/marks";
import { buildEngineData } from "../src/lib/page-data";
import { analyzeBars } from "../src/lib/rhymes";

const engine = createEngine(buildEngineData().data);

const WORD_EDGE = /[\p{L}\p{N}]/u;

// The slot of the mark on `word`: marks cover only the rhyming tail, so the mark sits inside the
// word's span in the bar.
function slotOf(bars: readonly AnalyzedBar[], word: string): number | undefined {
  for (const bar of bars) {
    const text = bar.text.toLowerCase();
    for (let at = text.indexOf(word); at !== -1; at = text.indexOf(word, at + 1)) {
      const end = at + word.length;
      if (WORD_EDGE.test(text[at - 1] ?? "") || WORD_EDGE.test(text[end] ?? "")) continue;
      const mark = bar.marks.find((item) => item.start >= at && item.end <= end);
      if (mark !== undefined) return mark.slot;
    }
  }
  return undefined;
}

function expectOneFamily(bars: readonly AnalyzedBar[], words: readonly string[]) {
  const slots = words.map((word) => slotOf(bars, word));
  expect(slots, `marks for ${words.join(" / ")}`).not.toContain(undefined);
  expect(new Set(slots).size, `${words.join(" / ")} share one family`).toBe(1);
  return slots[0];
}

describe("J-LAND-13 engine truth", () => {
  it("the Wohi Log verse: yaar / star is one family, shor / zor another", () => {
    const bars = analyzeBars(engine, verse, null);
    const a = expectOneFamily(bars, ["yaar", "star"]);
    const b = expectOneFamily(bars, ["shor", "zor"]);
    expect(a).not.toBe(b);
  });

  it.each([
    [0, ["jawani", "zubani", "kahani", "nishani"]],
    [1, ["intezaar", "kaarobaar", "laachaar", "akhbaar"]],
    [2, ["hater", "later", "creator", "traitor"]],
    [3, ["bunyaad", "ijaad", "aabaad", "yaad"]],
  ] as const)("hero example %i rhymes %j", (index, words) => {
    const example = hero.examples[index];
    if (!example) throw new Error(`No hero example ${String(index)}`);
    expectOneFamily(analyzeBars(engine, example, null), words);
  });

  it("every bar of every example has a syllable count", () => {
    for (const example of hero.examples) {
      for (const bar of analyzeBars(engine, example, null)) {
        expect(bar.syllables).toBeGreaterThan(0);
      }
    }
  });

  it("the headline: adhoore / poore is one family", () => {
    expectOneFamily(analyzeBars(engine, hero.headline, null), ["adhoore", "poore"]);
  });
});
