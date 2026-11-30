import { describe, expect, it } from "vitest";
import type { Draft } from "@barz/shared";
import { buildRefs } from "./prompts/context.js";
import { resolveProposal } from "./proposals.js";

const DRAFT: Draft = {
  sections: [
    {
      id: "verse-001",
      type: "verse",
      label: "",
      bars: [
        { id: "verse-bar-1", text: "one" },
        { id: "verse-bar-2", text: "two" },
        { id: "verse-bar-3", text: "three" },
      ],
    },
  ],
};
const refs = buildRefs(DRAFT);
const directions = [{ label: "A", lines: ["x", "y"], explanation: "" }];

describe("resolveProposal", () => {
  it("maps a contiguous rewrite to its bar ids and originals", () => {
    const resolved = resolveProposal(
      { kind: "rewrite", bars: ["b2", "B3"], directions },
      DRAFT,
      refs,
    );
    expect(resolved).toMatchObject({
      target: { section_id: "verse-001", bar_ids: ["verse-bar-2", "verse-bar-3"] },
      original: {
        bars: [
          { bar_id: "verse-bar-2", text: "two" },
          { bar_id: "verse-bar-3", text: "three" },
        ],
      },
      contract: { kind: "replace" },
    });
  });

  it("rejects unknown refs, gaps and a rewrite without bars", () => {
    expect(resolveProposal({ kind: "rewrite", bars: ["B9"], directions }, DRAFT, refs)).toEqual({
      error: expect.stringContaining('"B9"') as unknown,
    });
    expect(
      resolveProposal({ kind: "rewrite", bars: ["B1", "B3"], directions }, DRAFT, refs),
    ).toHaveProperty("error");
    expect(resolveProposal({ kind: "rewrite", directions }, DRAFT, refs)).toHaveProperty("error");
    expect(
      resolveProposal({ kind: "hook", section: "S7", directions }, DRAFT, refs),
    ).toHaveProperty("error");
  });

  it("continues after the last bar by default, and adds a new section with no anchor", () => {
    expect(
      resolveProposal({ kind: "continue", section: "S1", directions }, DRAFT, refs),
    ).toMatchObject({
      target: { section_id: "verse-001", insert_after_bar_id: "verse-bar-3" },
      contract: { kind: "insert", bar_count: 2 },
    });
    expect(
      resolveProposal({ kind: "continue", after: "B1", directions }, DRAFT, refs),
    ).toMatchObject({
      target: { insert_after_bar_id: "verse-bar-1" },
    });
    expect(resolveProposal({ kind: "chorus", directions }, DRAFT, refs)).toMatchObject({
      target: {},
      contract: { kind: "new_section", section_type: "chorus", bar_count: 2 },
    });
  });
});
