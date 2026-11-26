import { describe, expect, it } from "vitest";
import { createEngine } from "../../src/engine/index.js";
import { loadPacks } from "./helpers.js";

const engine = createEngine(loadPacks());

function rhymingPairs(text: string): string[] {
  const bar = engine.analyzeBar(text);
  return bar.internal
    .filter((pair) => !pair.repetition)
    .map(
      (pair) => `${bar.tokens[pair.a]?.norm ?? ""}/${bar.tokens[pair.b]?.norm ?? ""}:${pair.kind}`,
    );
}

describe("internal rhymes (FR-LYR-09)", () => {
  it("marks naya/naya as repetition, not rhyme", () => {
    const bar = engine.analyzeBar("Har roz naya hustle, har roz naya masla");
    const naya = bar.internal.find(
      (pair) => bar.tokens[pair.a]?.norm === "naya" && bar.tokens[pair.b]?.norm === "naya",
    );
    expect(naya).toMatchObject({ repetition: true, kind: "identical" });
  });

  it("finds seene/jeene inside a bar", () => {
    expect(rhymingPairs("Seene mein aag, jeene ki aas")).toContain("seene/jeene:perfect");
  });

  it("links street, beat, jeet and heat across languages", () => {
    const pairs = rhymingPairs("Street pe beat, jeet ki heat");
    for (const pair of [
      "street/beat:perfect",
      "street/jeet:perfect",
      "beat/heat:perfect",
      "jeet/heat:perfect",
    ]) {
      expect(pairs).toContain(pair);
    }
  });

  it("finds the Punjabi slant gall/chaal", () => {
    expect(rhymingPairs("Kudi di gall, sohni di chaal")).toContain("gall/chaal:slant");
  });

  it("ignores function words unless they end the bar", () => {
    const bar = engine.analyzeBar("Tu ka ki ke hai, phir bhi wo hai");
    const stops = bar.internal.filter((pair) =>
      ["ka", "ki", "ke"].includes(bar.tokens[pair.a]?.norm ?? ""),
    );
    expect(stops).toEqual([]);
  });

  it("does not mark one shared open syllable as an internal rhyme (bana/mera)", () => {
    expect(rhymingPairs("Koi na bana mera yaar").some((pair) => pair.startsWith("bana/mera"))).toBe(
      false,
    );
  });

  it("marks open one-syllable rhymes (fly/high/sky, flow/show, day/way)", () => {
    const sky = rhymingPairs("Fly high in the sky");
    for (const pair of ["fly/high", "fly/sky", "high/sky"])
      expect(
        sky.some((found) => found.startsWith(pair)),
        pair,
      ).toBe(true);
    expect(
      rhymingPairs("I got the flow, put on a show").some((found) => found.startsWith("flow/show")),
    ).toBe(true);
    expect(
      rhymingPairs("Day by day I find my way").some((found) => found.startsWith("day/way")),
    ).toBe(true);
  });
});
