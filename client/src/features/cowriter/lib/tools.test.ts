import { describe, expect, it } from "vitest";
import type { Brief, Draft } from "@barz/shared";
import { barRange, startersFor, toolsFor } from "./tools";

const draft: Draft = {
  sections: [
    {
      id: "verse-001",
      type: "verse",
      label: "",
      bars: [
        { id: "bar-a-0001", text: "a" },
        { id: "bar-b-0002", text: "b" },
      ],
    },
    { id: "hook-0001", type: "hook", label: "", bars: [{ id: "bar-c-0003", text: "c" }] },
  ],
};

const brief: Brief = {
  theme: "Winning after losing",
  moods: ["aggressive"],
  tone: null,
  story: null,
  notes: null,
  bpm_min: null,
  bpm_max: null,
  language_mix: { languages: ["roman_urdu"], balance: "balanced" },
};

describe("toolsFor", () => {
  it("offers song tools with nothing selected", () => {
    const keys = toolsFor(null).map((choice) => choice.key);
    expect(keys).toContain("titles");
    expect(keys).toContain("feedback:song");
    expect(keys).not.toContain("rewrite");
    expect(keys).not.toContain("continue");
  });

  it("offers bar tools within each tool's bar limit", () => {
    const two = toolsFor({ section_id: "verse-001", bar_ids: ["bar-a-0001", "bar-b-0002"] });
    expect(two.find((choice) => choice.tool === "rewrite")?.target).toEqual({
      section_id: "verse-001",
      bar_ids: ["bar-a-0001", "bar-b-0002"],
    });
    expect(two.find((choice) => choice.tool === "continue")?.target).toEqual({
      section_id: "verse-001",
      insert_after_bar_id: "bar-b-0002",
    });
    const five = toolsFor({ section_id: "verse-001", bar_ids: ["1", "2", "3", "4", "5"] }).map(
      (c) => c.tool,
    );
    expect(five).toContain("rewrite");
    expect(five).not.toContain("punchline");
  });
});

describe("barRange and starters", () => {
  it("counts bars through the whole draft", () => {
    expect(barRange(draft, ["bar-c-0003"])).toBe("B3");
    expect(barRange(draft, ["bar-a-0001", "bar-b-0002"])).toBe("B1–B2");
    expect(barRange(draft, ["missing"])).toBe("");
  });

  it("builds starters from the brief, none without one", () => {
    expect(startersFor(brief)).toEqual([
      "Shape the concept: Winning after losing",
      "Hook ideas for an aggressive track",
      "Title ideas",
    ]);
    expect(startersFor({ ...brief, theme: null, moods: [] })).toEqual([]);
  });
});
