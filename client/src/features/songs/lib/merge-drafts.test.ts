import type { Draft, SectionType } from "@barz/shared";
import { describe, expect, it } from "vitest";
import { mergeDrafts } from "./merge-drafts";

type Bars = [id: string, text: string][];

function draft(...sections: [id: string, bars: Bars, type?: SectionType, label?: string][]): Draft {
  return {
    sections: sections.map(([id, bars, type = "verse", label = ""]) => ({
      id,
      type,
      label,
      bars: bars.map(([barId, text]) => ({ id: barId, text })),
    })),
  };
}

let counter = 0;
const makeId = () => {
  counter += 1;
  return `copy-${String(counter).padStart(4, "0")}`;
};

const texts = (merged: Draft) => merged.sections.map((s) => s.bars.map((b) => b.text));

describe("mergeDrafts", () => {
  const base = draft([
    "sec-0001",
    [
      ["bar-0001", "one"],
      ["bar-0002", "two"],
      ["bar-0003", "three"],
    ],
  ]);

  it("takes each side's edit when only that side changed the bar", () => {
    const local = draft([
      "sec-0001",
      [
        ["bar-0001", "ONE"],
        ["bar-0002", "two"],
        ["bar-0003", "three"],
      ],
    ]);
    const remote = draft([
      "sec-0001",
      [
        ["bar-0001", "one"],
        ["bar-0002", "two"],
        ["bar-0003", "THREE"],
      ],
    ]);
    const result = mergeDrafts(base, local, remote, makeId);
    expect(texts(result.draft)).toEqual([["ONE", "two", "THREE"]]);
    expect(result.conflict_bar_ids).toEqual([]);
  });

  it("keeps remote in place and the local text right after it when both changed a bar", () => {
    const local = draft([
      "sec-0001",
      [
        ["bar-0001", "mine"],
        ["bar-0002", "two"],
        ["bar-0003", "three"],
      ],
    ]);
    const remote = draft([
      "sec-0001",
      [
        ["bar-0001", "theirs"],
        ["bar-0002", "two"],
        ["bar-0003", "three"],
      ],
    ]);
    const result = mergeDrafts(base, local, remote, makeId);
    expect(texts(result.draft)).toEqual([["theirs", "mine", "two", "three"]]);
    expect(result.conflict_bar_ids).toHaveLength(1);
    expect(result.draft.sections[0]?.bars[1]?.id).toBe(result.conflict_bar_ids[0]);
  });

  it("merges an identical change on both sides cleanly, so a retried save makes no copies", () => {
    const same = draft([
      "sec-0001",
      [
        ["bar-0001", "same edit"],
        ["bar-0002", "two"],
        ["bar-0003", "three"],
      ],
    ]);
    const result = mergeDrafts(base, same, same, makeId);
    expect(result.draft).toEqual(same);
    expect(result.conflict_bar_ids).toEqual([]);
  });

  it("keeps a bar deleted on one side and edited on the other, with the edit", () => {
    const local = draft([
      "sec-0001",
      [
        ["bar-0001", "one"],
        ["bar-0003", "three"],
      ],
    ]);
    const remote = draft([
      "sec-0001",
      [
        ["bar-0001", "one"],
        ["bar-0002", "TWO"],
        ["bar-0003", "three"],
      ],
    ]);
    expect(texts(mergeDrafts(base, local, remote, makeId).draft)).toEqual([
      ["one", "TWO", "three"],
    ]);
    expect(texts(mergeDrafts(base, remote, local, makeId).draft)).toEqual([
      ["one", "TWO", "three"],
    ]);
  });

  it("deletes a bar deleted on one side and untouched on the other", () => {
    const local = draft([
      "sec-0001",
      [
        ["bar-0001", "one"],
        ["bar-0003", "three"],
      ],
    ]);
    expect(texts(mergeDrafts(base, local, base, makeId).draft)).toEqual([["one", "three"]]);
  });

  it("keeps bars added on either side after their nearest predecessor", () => {
    const local = draft([
      "sec-0001",
      [
        ["bar-0001", "one"],
        ["bar-0010", "local new"],
        ["bar-0002", "two"],
        ["bar-0003", "three"],
      ],
    ]);
    const remote = draft([
      "sec-0001",
      [
        ["bar-0001", "one"],
        ["bar-0002", "two"],
        ["bar-0003", "three"],
        ["bar-0020", "remote new"],
      ],
    ]);
    expect(texts(mergeDrafts(base, local, remote, makeId).draft)).toEqual([
      ["one", "local new", "two", "three", "remote new"],
    ]);
  });

  it("uses the only side's reorder, and remote's order when both reordered", () => {
    const reordered = draft([
      "sec-0001",
      [
        ["bar-0003", "three"],
        ["bar-0001", "one"],
        ["bar-0002", "two"],
      ],
    ]);
    expect(texts(mergeDrafts(base, reordered, base, makeId).draft)).toEqual([
      ["three", "one", "two"],
    ]);
    const remoteOrder = draft([
      "sec-0001",
      [
        ["bar-0002", "two"],
        ["bar-0003", "three"],
        ["bar-0001", "one"],
      ],
    ]);
    expect(texts(mergeDrafts(base, reordered, remoteOrder, makeId).draft)).toEqual([
      ["two", "three", "one"],
    ]);
  });

  it("keeps a section deleted on one side but changed on the other, and takes local type and label", () => {
    const twoSections = draft(
      ["sec-0001", [["bar-0001", "one"]]],
      ["sec-0002", [["bar-0002", "hook line"]], "hook"],
    );
    const localDeleted = draft(["sec-0001", [["bar-0001", "one"]]]);
    const remoteEdited = draft(
      ["sec-0001", [["bar-0001", "one"]]],
      ["sec-0002", [["bar-0002", "hook line edited"]], "hook"],
    );
    expect(texts(mergeDrafts(twoSections, localDeleted, remoteEdited, makeId).draft)).toEqual([
      ["one"],
      ["hook line edited"],
    ]);
    const localRetyped = draft(
      ["sec-0001", [["bar-0001", "one"]], "intro", "Opening"],
      ["sec-0002", [["bar-0002", "hook line"]], "hook"],
    );
    const remoteRetyped = draft(
      ["sec-0001", [["bar-0001", "one"]], "outro"],
      ["sec-0002", [["bar-0002", "hook line"]], "hook"],
    );
    const merged = mergeDrafts(twoSections, localRetyped, remoteRetyped, makeId).draft;
    expect(merged.sections[0]).toMatchObject({ type: "intro", label: "Opening" });
  });

  it("drops a section deleted on one side and untouched on the other", () => {
    const twoSections = draft(
      ["sec-0001", [["bar-0001", "one"]]],
      ["sec-0002", [["bar-0002", "x"]]],
    );
    const localDeleted = draft(["sec-0001", [["bar-0001", "one"]]]);
    expect(mergeDrafts(twoSections, localDeleted, twoSections, makeId).draft).toEqual(localDeleted);
  });

  it("is deterministic for the same inputs", () => {
    const local = draft([
      "sec-0001",
      [
        ["bar-0001", "a"],
        ["bar-0002", "two"],
        ["bar-0003", "three"],
      ],
    ]);
    const remote = draft([
      "sec-0001",
      [
        ["bar-0001", "b"],
        ["bar-0002", "two"],
        ["bar-0003", "three"],
      ],
    ]);
    const fixedId = () => "copy-fixed-01";
    expect(mergeDrafts(base, local, remote, fixedId)).toEqual(
      mergeDrafts(base, local, remote, fixedId),
    );
  });
});
