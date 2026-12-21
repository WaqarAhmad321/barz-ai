import { describe, expect, it } from "vitest";
import { chatStreamEvent } from "@barz/shared";
import { createSseParser } from "./sse";

const message = {
  id: "65a000000000000000000001",
  role: "assistant",
  text: "Done.",
  status: "complete",
  reply_to: null,
  selection: null,
  suggestion_ids: [],
  model: "claude-sonnet-5-5",
  error_code: null,
  created_at: "2026-11-29T10:00:00.000Z",
};

describe("createSseParser", () => {
  it("joins frames split across chunks and skips ping comments", () => {
    const parser = createSseParser(chatStreamEvent);
    expect(parser.push('event: delta\nid: 1\ndata: {"te')).toEqual([]);
    expect(
      parser.push('xt":"Hi"}\n\n: ping\n\nevent: delta\nid: 2\ndata: {"text":" there"}\n\n'),
    ).toEqual([
      { event: "delta", id: 1, data: { text: "Hi" } },
      { event: "delta", id: 2, data: { text: " there" } },
    ]);
  });

  it("parses a done event against the contract and rejects a broken one", () => {
    const parser = createSseParser(chatStreamEvent);
    const done = `event: done\nid: 3\ndata: ${JSON.stringify({
      assistant_message: message,
      budget: { used_pct: 12.5, resets_at: "2026-11-30T00:00:00.000Z" },
    })}\n\n`;
    expect(parser.push(done)[0]?.event).toBe("done");
    expect(() => parser.push('event: done\nid: 4\ndata: {"nope":true}\n\n')).toThrow();
  });
});
