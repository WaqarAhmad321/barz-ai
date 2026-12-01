import { describe, expect, it } from "vitest";
import type { Draft } from "@barz/shared";
import { lyricEngine } from "../../core/text/lyric-engine.js";
import { lyricTokens } from "./lyric-tokens.js";

const draft: Draft = {
  sections: [
    {
      id: "verse-001",
      type: "verse",
      label: "",
      bars: [
        { id: "verse-bar-1", text: "[spoken] Raaste mushkil the (yeah) street pe" },
        { id: "verse-bar-2", text: "   " },
        { id: "verse-bar-3", text: "Main 2024 mein آگے" },
      ],
    },
    { id: "hook-00001", type: "hook", label: "", bars: [{ id: "hook-bar-1", text: "Jeet pe" }] },
  ],
};

describe("lyric tokens", () => {
  it("drops directions, marks optional words and skips empty bars", async () => {
    const engine = await lyricEngine();
    const { bars, written_syllables } = lyricTokens(engine, draft, null);
    expect(bars.map((bar) => bar.ref)).toEqual(["verse-bar-1", "verse-bar-3", "hook-bar-1"]);
    const first = bars[0];
    expect(first?.words).toHaveLength(6);
    expect(first?.words.map((word) => word.optional)).toEqual([
      false,
      false,
      false,
      true,
      false,
      false,
    ]);
    expect(first?.words[0]?.pronunciations[0]?.length).toBeGreaterThan(2);
    expect(written_syllables["verse-bar-1"]).toBeGreaterThan(5);
  });

  it("turns numbers and Urdu script into wildcards", async () => {
    const engine = await lyricEngine();
    const bar = lyricTokens(engine, draft, null).bars[1];
    expect(bar?.words.map((word) => word.pronunciations.length === 0)).toEqual([
      false,
      true,
      false,
      true,
    ]);
  });

  it("limits the bars to the chosen sections", async () => {
    const engine = await lyricEngine();
    expect(lyricTokens(engine, draft, [1]).bars.map((bar) => bar.ref)).toEqual(["hook-bar-1"]);
  });
});
