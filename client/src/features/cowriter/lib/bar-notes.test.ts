import { describe, expect, it } from "vitest";
import { suggestion, type Suggestion } from "@barz/shared";
import { notesForBar } from "./bar-notes";
import { loopSuggestion } from "./writer-fixture";

const BAR_A = "a00000000001";
const BAR_B = "a00000000002";
const CHILD = "65a000000000000000000009";

function feedback(): Suggestion {
  return suggestion.parse({
    ...loopSuggestion(),
    kind: "feedback",
    status: "info",
    directions: [],
    writer_loop: null,
    report: {
      summary: "Strong hook, the verse sags in the middle.",
      items: [
        {
          kind: "rhyme",
          bar_ids: [BAR_A],
          text: "Yaar / star lands hard.",
          child_suggestion_id: null,
        },
        {
          kind: "flow",
          bar_ids: [BAR_B, BAR_A],
          text: "Bars 2 and 1 say the same thing.",
          child_suggestion_id: CHILD,
        },
        { kind: "other", bar_ids: [], text: "The song needs a bridge.", child_suggestion_id: null },
      ],
    },
  });
}

describe("notesForBar", () => {
  it("pins each note to the first bar it names", () => {
    expect(notesForBar(feedback(), BAR_A).map((note) => note.text)).toEqual([
      "Yaar / star lands hard.",
    ]);
    expect(notesForBar(feedback(), BAR_B)).toEqual([
      {
        key: `${feedback().id}:1`,
        text: "Bars 2 and 1 say the same thing.",
        bars: 2,
        child_suggestion_id: CHILD,
      },
    ]);
  });

  it("pins nothing for a note without bars, a bar it doesn't name, or no report", () => {
    expect(notesForBar(feedback(), "a00000000003")).toEqual([]);
    expect(notesForBar(loopSuggestion(), BAR_A)).toEqual([]);
    expect(notesForBar(undefined, BAR_A)).toEqual([]);
  });
});
