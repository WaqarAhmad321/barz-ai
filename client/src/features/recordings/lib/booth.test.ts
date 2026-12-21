import { describe, expect, it } from "vitest";
import type { Draft } from "@barz/shared";
import { boothHeading, countInBeatsLeft, prompterSections, sectionAtBar } from "./booth";

const draft: Draft = {
  sections: [
    {
      id: "h",
      type: "hook",
      label: "",
      bars: [
        { id: "h1", text: "Gira tha jab" },
        { id: "h2", text: "  " },
      ],
    },
    { id: "v1", type: "verse", label: "", bars: [] },
    {
      id: "v2",
      type: "verse",
      label: "",
      bars: [
        { id: "v2a", text: "Aaj wohi log" },
        { id: "v2b", text: "Phone pe" },
      ],
    },
  ],
};

describe("prompterSections", () => {
  it("lists written bars under their section names with their bar on the timeline", () => {
    expect(prompterSections(draft)).toEqual([
      { id: "h", title: "Hook", bars: [{ id: "h1", number: 1, text: "Gira tha jab" }] },
      {
        id: "v2",
        title: "Verse 2",
        bars: [
          { id: "v2a", number: 4, text: "Aaj wohi log" },
          { id: "v2b", number: 5, text: "Phone pe" },
        ],
      },
    ]);
  });
});

describe("sectionAtBar", () => {
  it("names the section a bar falls in, an empty section taking one bar", () => {
    expect(sectionAtBar(draft, 2)).toBe("Hook");
    expect(sectionAtBar(draft, 3)).toBe("Verse 1");
    expect(sectionAtBar(draft, 5)).toBe("Verse 2");
    expect(sectionAtBar(draft, 9)).toBeNull();
  });
});

describe("countInBeatsLeft", () => {
  it("counts down whole beats until the beat starts", () => {
    // One measure of four beats over 2 seconds, the beat starting at 12.
    expect(countInBeatsLeft(10, 12, 2, 4)).toBe(4);
    expect(countInBeatsLeft(10.6, 12, 2, 4)).toBe(3);
    expect(countInBeatsLeft(11.9, 12, 2, 4)).toBe(1);
    expect(countInBeatsLeft(12, 12, 2, 4)).toBeNull();
  });

  it("has nothing to count without a count-in", () => {
    expect(countInBeatsLeft(10, 10, 0, 0)).toBeNull();
  });
});

describe("boothHeading", () => {
  const main = { role: "main", status: "ready", is_best: false } as const;

  it("asks for lyrics first", () => {
    expect(boothHeading({ filled_bars: 0, takes: [], start_section: "Hook" })).toBe(
      "Pehle likho, phir record karo.",
    );
  });

  it("names the section the take starts in until a main take is kept", () => {
    expect(boothHeading({ filled_bars: 8, takes: [], start_section: "Verse 2" })).toBe(
      "Verse 2 record karo.",
    );
    expect(
      boothHeading({
        filled_bars: 8,
        takes: [{ ...main, status: "failed" }],
        start_section: null,
      }),
    ).toBe("Pehla take record karo.");
  });

  it("asks to star one of several main takes, then for doubles and ad-libs", () => {
    expect(boothHeading({ filled_bars: 8, takes: [main, main], start_section: null })).toBe(
      "Sabse acha take chuno.",
    );
    expect(boothHeading({ filled_bars: 8, takes: [main], start_section: null })).toBe(
      "Ab doubles record karo.",
    );
    const double = { ...main, role: "double" } as const;
    expect(boothHeading({ filled_bars: 8, takes: [main, double], start_section: null })).toBe(
      "Ad-libs daalo.",
    );
    const adlib = { ...main, role: "adlib" } as const;
    expect(
      boothHeading({ filled_bars: 8, takes: [main, double, adlib], start_section: null }),
    ).toBe("Awaaz pakki. Ab mix karo.");
  });
});
