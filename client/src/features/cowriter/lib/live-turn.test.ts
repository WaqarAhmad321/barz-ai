import { describe, expect, it } from "vitest";
import type { ChatMessage } from "@barz/shared";
import { applyEvent, failTurn, isRunning, pendingSuggestions, startTurn } from "./live-turn";

const userMessage: ChatMessage = {
  id: "65a000000000000000000001",
  role: "user",
  text: "Hook ideas",
  status: "complete",
  reply_to: null,
  selection: null,
  suggestion_ids: [],
  model: null,
  error_code: null,
  created_at: "2026-11-29T10:00:00.000Z",
};
const reply: ChatMessage = {
  ...userMessage,
  id: "65a000000000000000000002",
  role: "assistant",
  text: "Here you go.",
  reply_to: userMessage.id,
};

describe("live turn", () => {
  it("grows the reply from start through deltas to done", () => {
    let turn = startTurn("Hook ideas");
    expect(isRunning(turn)).toBe(true);
    turn = applyEvent(turn, {
      event: "start",
      id: 0,
      data: {
        user_message: userMessage,
        assistant_message_id: reply.id,
        model: "m",
        provider: "stub",
      },
    });
    turn = applyEvent(turn, { event: "delta", id: 1, data: { text: "Here " } });
    turn = applyEvent(turn, { event: "drafting", id: 2, data: { kind: "lyrics" } });
    expect(turn.drafting).toBe(true);
    turn = applyEvent(turn, { event: "delta", id: 3, data: { text: "you go." } });
    turn = applyEvent(turn, {
      event: "done",
      id: 4,
      data: {
        assistant_message: reply,
        budget: { used_pct: 3, resets_at: "2026-11-30T00:00:00.000Z" },
      },
    });
    expect(turn).toMatchObject({
      phase: "finished",
      text: "Here you go.",
      drafting: false,
      assistant_message: reply,
    });
    expect(isRunning(turn)).toBe(false);
  });

  it("keeps the first terminal outcome", () => {
    const failed = failTurn(startTurn("x"), { code: "ai_budget_exceeded", detail: "Used up." });
    expect(failed.phase).toBe("failed");
    expect(failTurn(failed, { code: "network_error", detail: "Dropped." }).error?.code).toBe(
      "ai_budget_exceeded",
    );
  });
});

describe("pendingSuggestions", () => {
  const streamed = { id: "65a000000000000000000009" };

  it("keeps a streamed suggestion the history does not hold yet", () => {
    expect(pendingSuggestions([streamed], [reply])).toEqual([streamed]);
  });

  it("drops a streamed suggestion once a fetched message carries it", () => {
    const fetched = { ...reply, suggestion_ids: [streamed.id] };
    expect(pendingSuggestions([streamed], [userMessage, fetched])).toEqual([]);
  });
});
