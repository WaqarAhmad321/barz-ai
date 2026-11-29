import type { Draft } from "@barz/shared";
import { describe, expect, it } from "vitest";
import { diffBarWords } from "@/shared/lib/text-diff";
import { diffDrafts } from "./diff-drafts";

function draft(...sections: [string, [string, string][]][]): Draft {
  return {
    sections: sections.map(([id, bars]) => ({
      id,
      type: "verse",
      label: "",
      bars: bars.map(([barId, text]) => ({ id: barId, text })),
    })),
  };
}

const changes = (from: Draft, to: Draft) =>
  diffDrafts(from, to).sections.flatMap((section) => section.rows.map((row) => row.change));

describe("diffBarWords", () => {
  it("marks changed words in Roman Urdu and English", () => {
    expect(diffBarWords("dil ki baat hai", "dil ki raat hai")).toEqual([
      { text: "dil ki ", kind: "same" },
      { text: "baat", kind: "removed" },
      { text: "raat", kind: "added" },
      { text: " hai", kind: "same" },
    ]);
  });

  it("ignores whitespace-only changes", () => {
    expect(diffBarWords("dil  ki baat", "dil ki baat").every((part) => part.kind === "same")).toBe(
      true,
    );
  });

  it("splits Urdu script into words", () => {
    const parts = diffBarWords("دل کی بات", "دل کی رات");
    expect(parts.filter((part) => part.kind !== "same").map((part) => part.text)).toEqual([
      "بات",
      "رات",
    ]);
  });
});

describe("diffDrafts", () => {
  const from = draft([
    "sec-0001",
    [
      ["bar-0001", "one"],
      ["bar-0002", "two"],
      ["bar-0003", "three"],
    ],
  ]);

  it("shows no changes for the same draft", () => {
    expect(diffDrafts(from, from).summary).toEqual({ added: 0, removed: 0, changed: 0, moved: 0 });
  });

  it("marks added, removed and changed bars with a summary", () => {
    const to = draft([
      "sec-0001",
      [
        ["bar-0001", "one!"],
        ["bar-0003", "three"],
        ["bar-0004", "four"],
      ],
    ]);
    expect(changes(from, to)).toEqual(["changed", "unchanged", "added", "removed"]);
    expect(diffDrafts(from, to).summary).toEqual({ added: 1, removed: 1, changed: 1, moved: 0 });
  });

  it("marks a bar that changed place or section as moved", () => {
    const reordered = draft([
      "sec-0001",
      [
        ["bar-0003", "three"],
        ["bar-0001", "one"],
        ["bar-0002", "two"],
      ],
    ]);
    expect(changes(from, reordered)).toEqual(["moved", "unchanged", "unchanged"]);
    const otherSection = draft(
      [
        "sec-0001",
        [
          ["bar-0001", "one"],
          ["bar-0002", "two"],
        ],
      ],
      ["sec-0002", [["bar-0003", "three"]]],
    );
    expect(changes(from, otherSection)).toEqual(["unchanged", "unchanged", "moved"]);
  });

  it("matches a retyped bar with the same text in the same section as unchanged", () => {
    const newIds = draft([
      "sec-0001",
      [
        ["bar-0001", "one"],
        ["bar-0009", "two"],
        ["bar-0003", "three"],
      ],
    ]);
    expect(changes(from, newIds)).toEqual(["unchanged", "unchanged", "unchanged"]);
  });
});
