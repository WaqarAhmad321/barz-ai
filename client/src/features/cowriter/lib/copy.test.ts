import { describe, expect, it } from "vitest";
import type { ChatMessage } from "@barz/shared";
import { budgetLeftText, canRetry, replyErrorText } from "./copy";

const reply: ChatMessage = {
  id: "65a000000000000000000002",
  role: "assistant",
  text: "",
  status: "failed",
  reply_to: "65a000000000000000000001",
  selection: null,
  suggestion_ids: [],
  model: null,
  error_code: "ai_unavailable",
  created_at: "2026-11-29T10:00:00.000Z",
};

describe("co-writer copy", () => {
  it("says how much budget is left", () => {
    expect(budgetLeftText(38)).toBe("62% of today's AI left");
    expect(budgetLeftText(100)).toBe("0% of today's AI left");
  });

  it("explains each failure in plain words", () => {
    expect(replyErrorText("ai_refused", null)).toContain("I can't write that one");
    expect(replyErrorText("ai_budget_exceeded", null)).toContain("budget is used up");
    expect(replyErrorText("ai_unavailable", null)).toBe(
      "The co-writer is busy right now. Try again in a moment.",
    );
  });

  it("offers retry on failed and stopped replies, never on a refusal", () => {
    expect(canRetry(reply)).toBe(true);
    expect(canRetry({ ...reply, status: "stopped", error_code: null })).toBe(true);
    expect(canRetry({ ...reply, status: "refused", error_code: "ai_refused" })).toBe(false);
    expect(canRetry({ ...reply, role: "user" })).toBe(false);
  });
});
