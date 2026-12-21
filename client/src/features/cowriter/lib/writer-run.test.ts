import { describe, expect, it } from "vitest";
import {
  applyWriterEvent,
  startWriterRun,
  stepDetail,
  stepStatus,
  stopWriterRun,
} from "./writer-run";
import { loopSuggestion } from "./writer-fixture";

const base = { id: 0 };

describe("writer run", () => {
  it("moves the active step along the loop and completes the earlier ones", () => {
    let state = startWriterRun();
    expect(stepStatus(state, "planning")).toBe("waiting");
    state = applyWriterEvent(state, { ...base, event: "planning", data: {} });
    expect(stepStatus(state, "planning")).toBe("active");
    state = applyWriterEvent(state, { ...base, event: "writing", data: { done: 0, total: 3 } });
    state = applyWriterEvent(state, { ...base, event: "writing", data: { done: 2, total: 3 } });
    expect(stepStatus(state, "planning")).toBe("complete");
    expect(stepStatus(state, "writing")).toBe("active");
    expect(stepDetail(state, "writing")).toBe("(2/3)");
    expect(stepStatus(state, "judging")).toBe("waiting");
    state = applyWriterEvent(state, { ...base, event: "judging", data: {} });
    state = applyWriterEvent(state, { ...base, event: "rewriting", data: { bars: [3, 4] } });
    expect(stepStatus(state, "judging")).toBe("complete");
    expect(stepStatus(state, "rewriting")).toBe("active");
    expect(stepDetail(state, "rewriting")).toBe("3, 4");
  });

  it("marks steps the loop never reached as skipped once done", () => {
    let state = startWriterRun();
    state = applyWriterEvent(state, { ...base, event: "planning", data: {} });
    state = applyWriterEvent(state, {
      ...base,
      event: "done",
      data: { suggestion: loopSuggestion() },
    });
    expect(state.phase).toBe("done");
    expect(state.suggestion?.id).toBe(loopSuggestion().id);
    expect(stepStatus(state, "planning")).toBe("complete");
    expect(stepStatus(state, "writing")).toBe("skipped");
    expect(stepStatus(state, "judging")).toBe("skipped");
    expect(stepStatus(state, "rewriting")).toBe("skipped");
  });

  it("keeps the error text on a failed run and stops cleanly", () => {
    const state = applyWriterEvent(startWriterRun(), {
      ...base,
      event: "error",
      data: {
        type: "about:blank",
        title: "Unavailable",
        status: 503,
        detail: "The AI is busy. Try again.",
        code: "ai_unavailable",
        request_id: "req_1",
      },
    });
    expect(state).toMatchObject({ phase: "failed", error: "The AI is busy. Try again." });
    expect(stopWriterRun(startWriterRun()).phase).toBe("stopped");
  });
});
