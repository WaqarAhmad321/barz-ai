import { describe, expect, it } from "vitest";
import type { Draft, SectionType } from "@barz/shared";
import { writeContextLine, writeHeading } from "./write-heading";

function draftOf(...sections: [SectionType, string[], string?][]): Draft {
  return {
    sections: sections.map(([type, bars, label], index) => ({
      id: `s${String(index)}`,
      type,
      label: label ?? "",
      bars: bars.map((text, barIndex) => ({ id: `s${String(index)}b${String(barIndex)}`, text })),
    })),
  };
}

const lines = (count: number) =>
  Array.from({ length: count }, (_, index) => `bar ${String(index)}`);

describe("writeHeading", () => {
  it("asks for the first bar while nothing is written", () => {
    expect(writeHeading({ sections: [] })).toBe("Pehla bar likho.");
    expect(writeHeading(draftOf(["verse", ["", "  "]]))).toBe("Pehla bar likho.");
  });

  it("names the first section with no words yet", () => {
    const draft = draftOf(["hook", ["Gira tha jab"]], ["verse", lines(8)], ["verse", [""]]);
    expect(writeHeading(draft)).toBe("Verse 2 likho.");
  });

  it("uses the artist's own section name", () => {
    expect(writeHeading(draftOf(["verse", ["raat"]], ["other", [], "Outro jam"]))).toBe(
      "Outro jam likho.",
    );
  });

  it("asks for a hook when every section is written, the song is short and has none", () => {
    expect(writeHeading(draftOf(["verse", lines(8)]))).toBe("Hook likho.");
  });

  it("asks for another verse when a hook exists and the song is short", () => {
    expect(writeHeading(draftOf(["hook", lines(4)], ["verse", lines(8)]))).toBe(
      "Agla verse likho.",
    );
  });

  it("sends the artist to record at 16 filled bars", () => {
    expect(writeHeading(draftOf(["hook", lines(4)], ["verse", lines(12)]))).toBe(
      "Likh liya. Ab record karo.",
    );
  });
});

describe("writeContextLine", () => {
  const now = Date.parse("2026-12-21T12:00:00Z");

  it("states the draft, the last edit and the sections that are down", () => {
    const draft = draftOf(["hook", ["a"]], ["verse", ["b"]], ["verse", [""]]);
    expect(
      writeContextLine({ draft, revision: 7, saved_at: new Date(now - 4 * 60_000), now }),
    ).toBe("Draft 7 · edited 4 min ago · Hook and Verse 1 are down");
  });

  it("lists one or three sections in words and more as a count", () => {
    const one = draftOf(["hook", ["a"]]);
    expect(writeContextLine({ draft: one, revision: 1, saved_at: null, now })).toBe(
      "Draft 1 · Hook is down",
    );
    const three = draftOf(["intro", ["a"]], ["hook", ["b"]], ["verse", ["c"]]);
    expect(writeContextLine({ draft: three, revision: 2, saved_at: null, now })).toBe(
      "Draft 2 · Intro, Hook and Verse are down",
    );
    const four = draftOf(["intro", ["a"]], ["hook", ["b"]], ["verse", ["c"]], ["outro", ["d"]]);
    expect(writeContextLine({ draft: four, revision: 2, saved_at: null, now })).toBe(
      "Draft 2 · 4 sections are down",
    );
  });

  it("reads a fresh song plainly", () => {
    expect(
      writeContextLine({ draft: draftOf(["verse", [""]]), revision: 0, saved_at: null, now }),
    ).toBe("New draft · Nothing down yet");
  });

  it("rounds the last edit down to minutes, hours and days", () => {
    const draft = draftOf(["verse", [""]]);
    const line = (ms: number) =>
      writeContextLine({ draft, revision: 3, saved_at: new Date(now - ms), now });
    expect(line(20_000)).toContain("edited just now");
    expect(line(2 * 3_600_000 + 5)).toContain("edited 2 h ago");
    expect(line(86_400_000)).toContain("edited 1 day ago");
    expect(line(3 * 86_400_000)).toContain("edited 3 days ago");
  });
});
