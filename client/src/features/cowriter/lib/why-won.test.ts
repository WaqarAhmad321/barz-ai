import { describe, expect, it } from "vitest";
import { loopSuggestion } from "./writer-fixture";
import { explainWin, runnerUps } from "./why-won";

describe("why this won", () => {
  it("lists the plan, scores, fixed bars and the winner's judge notes", () => {
    const why = explainWin(loopSuggestion());
    expect(why?.plan?.angle).toBe("A voice note");
    expect(why?.drafts).toEqual([
      { direction_index: 0, label: "Voice note", score_pct: 76, is_winner: true },
      { direction_index: 1, label: "Half", score_pct: 50, is_winner: false },
      { direction_index: 2, label: "Diary", score_pct: 30, is_winner: false },
    ]);
    expect(why?.rewrites).toEqual([
      { bar: 2, before: "Sab theek tha", after: "Mic pe jo bola", kept: true },
    ]);
    expect(why?.notes).toEqual([{ bar: 2, note: "Reads like a diary line." }]);
    expect(why?.failures).toEqual([]);
  });

  it("says what failed, and has nothing for a suggestion the loop didn't make", () => {
    const suggestion = loopSuggestion();
    const failed = {
      ...suggestion,
      writer_loop: suggestion.writer_loop && {
        ...suggestion.writer_loop,
        stages_failed: ["judge" as const],
      },
    };
    expect(explainWin(failed)?.failures[0]).toContain("judge");
    const single = { ...suggestion, writer_loop: null };
    expect(explainWin(single)).toBeNull();
    expect(runnerUps(single)).toEqual([]);
  });

  it("leaves the winner out of the runners-up", () => {
    expect(runnerUps(loopSuggestion()).map((direction) => direction.label)).toEqual([
      "Half",
      "Diary",
    ]);
  });
});
