import { createEngine } from "@barz/shared/engine";
import { describe, expect, it } from "vitest";
import { buildEngineData } from "../src/lib/page-data";
import { finderDemo } from "../src/lib/rhymes";

const engine = createEngine(buildEngineData().data);
const syllables = (word: string) => engine.syllables(word).count;

describe("J-LAND-14 rhyme finder groups", () => {
  it("puts short perfect rhymes in Pakki and three-syllable ones or longer in Lambi", () => {
    const demo = finderDemo(engine, "yaar");
    expect(demo).not.toBeNull();
    const pakki = demo?.groups.find((group) => group.kind === "perfect");
    const lambi = demo?.groups.find((group) => group.kind === "long");
    expect(pakki?.words.length).toBeGreaterThan(0);
    for (const word of pakki?.words ?? []) expect(syllables(word.text)).toBeLessThan(3);
    for (const word of lambi?.words ?? []) expect(syllables(word.text)).toBeGreaterThanOrEqual(3);
  });
});
