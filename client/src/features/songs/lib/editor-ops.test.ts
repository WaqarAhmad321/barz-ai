import type { Draft } from "@barz/shared";
import { describe, expect, it } from "vitest";
import {
  editableDraft,
  isBlank,
  mergeWithPrevious,
  moveBar,
  pasteAtEnd,
  pasteLines,
  splitBar,
} from "./editor-ops";

const draft: Draft = {
  sections: [
    {
      id: "sec-0001",
      type: "verse",
      label: "",
      bars: [
        { id: "bar-0001", text: "raat ki baat" },
        { id: "bar-0002", text: "dil ki baat" },
      ],
    },
  ],
};

const texts = (d: Draft) => d.sections.map((s) => s.bars.map((b) => b.text));

describe("editor operations", () => {
  it("splits at the caret: the bar keeps its id, the rest becomes a new bar", () => {
    const result = splitBar(draft, "bar-0001", 4);
    expect(texts(result.draft)).toEqual([["raat", " ki baat", "dil ki baat"]]);
    expect(result.draft.sections[0]?.bars[0]?.id).toBe("bar-0001");
    expect(result.caret?.bar_id).toBe(result.draft.sections[0]?.bars[1]?.id);
  });

  it("merges into the previous bar, which keeps its id", () => {
    const result = mergeWithPrevious(draft, "bar-0002");
    expect(texts(result?.draft ?? draft)).toEqual([["raat ki baatdil ki baat"]]);
    expect(result?.caret).toEqual({ bar_id: "bar-0001", at: "raat ki baat".length });
    expect(mergeWithPrevious(draft, "bar-0001")).toBeNull();
  });

  it("moves a bar and keeps its id", () => {
    const moved = moveBar(draft, "bar-0002", -1);
    expect(moved.sections[0]?.bars.map((b) => b.id)).toEqual(["bar-0002", "bar-0001"]);
  });

  it("pastes one bar per line, starts sections from headers and drops blank lines", () => {
    const result = pasteLines(
      draft,
      { bar_id: "bar-0002", at: 0 },
      "first line\n\n[Hook]\nhook one\nhook two",
    );
    expect(texts(result.draft)).toEqual([
      ["raat ki baat", "first line"],
      ["hook one", "hook twodil ki baat"],
    ]);
    expect(result.draft.sections[1]?.type).toBe("hook");
    expect(result.skipped).toBe(0);
  });

  it("keeps the text after the caret at the end of the last pasted bar", () => {
    const result = pasteLines(draft, { bar_id: "bar-0001", at: 5 }, "A\nB");
    expect(texts(result.draft)).toEqual([["raat A", "Bki baat", "dil ki baat"]]);
  });

  it("leaves out what would break a section's bar bound and counts it", () => {
    const lines = Array.from({ length: 70 }, (_, i) => `line ${String(i)}`).join("\n");
    const result = pasteLines(draft, { bar_id: "bar-0002", at: 11 }, lines);
    expect(result.draft.sections[0]?.bars).toHaveLength(64);
    expect(result.skipped).toBe(70 - 63);
  });

  it("treats an empty draft as one empty verse", () => {
    const empty: Draft = { sections: [] };
    expect(isBlank(empty)).toBe(true);
    const editable = editableDraft(empty);
    expect(editable.sections).toHaveLength(1);
    expect(isBlank(editable)).toBe(true);
    expect(isBlank(draft)).toBe(false);
  });
});

describe("pasteAtEnd", () => {
  const texts = (sections: { type: string; bars: { text: string }[] }[]) =>
    sections.map((section) => [section.type, ...section.bars.map((bar) => bar.text)]);

  it("fills an empty song, with no empty section or bar left over", () => {
    const { draft } = pasteAtEnd({ sections: [] }, "[Hook]\nek\n\ndo\n[Verse]\nteen");
    expect(texts(draft.sections)).toEqual([
      ["hook", "ek", "do"],
      ["verse", "teen"],
    ]);
  });

  it("adds after the last bar and keeps what is written", () => {
    const song = pasteAtEnd({ sections: [] }, "pehli\ndoosri").draft;
    expect(texts(pasteAtEnd(song, "teesri\nchauthi").draft.sections)).toEqual([
      ["verse", "pehli", "doosri", "teesri", "chauthi"],
    ]);
    expect(texts(pasteAtEnd(song, "[Hook]\nhook line").draft.sections)).toEqual([
      ["verse", "pehli", "doosri"],
      ["hook", "hook line"],
    ]);
  });
});
