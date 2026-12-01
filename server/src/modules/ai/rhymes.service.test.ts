import { describe, expect, it } from "vitest";
import { lyricEngine } from "../../core/text/lyric-engine.js";
import { verifyRhymes } from "./rhymes.service.js";

const request = { query: "jeet", filter: "all", count: 20 } as const;

describe("verifyRhymes", () => {
  it("keeps only perfect and slant rhymes, best first, without the query or duplicates", async () => {
    const engine = await lyricEngine();
    const items = verifyRhymes(engine, request, {
      candidates: [
        { text: "table" },
        { text: "street" },
        { text: "jeet" },
        { text: "on repeat" },
        { text: "Street" },
        { text: "meet" },
      ],
    });
    const texts = items.map((item) => item.text);
    expect(texts).toContain("street");
    expect(texts).not.toContain("table");
    expect(texts).not.toContain("jeet");
    expect(texts.filter((text) => text.toLowerCase() === "street")).toHaveLength(1);
    expect(items.every((item) => item.kind === "perfect" || item.kind === "slant")).toBe(true);
    const scores = items.map((item) => item.score);
    expect(scores).toEqual([...scores].sort((a, b) => b - a));
  });

  it("applies the filter and the count", async () => {
    const engine = await lyricEngine();
    const output = { candidates: [{ text: "street" }, { text: "meet" }, { text: "seat" }] };
    expect(verifyRhymes(engine, { ...request, count: 1 }, output)).toHaveLength(1);
    for (const item of verifyRhymes(engine, { ...request, filter: "perfect" }, output)) {
      expect(item.kind).toBe("perfect");
    }
  });
});
