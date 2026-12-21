import { describe, expect, it } from "vitest";
import { clampPlan, judgeNote, judgeScore, planOutput, rewriteText } from "./prompts.js";

const long = (length: number) => "x".repeat(length);

describe("the writer plan", () => {
  it("accepts an oversized plan and cuts it to size", () => {
    const raw = {
      angle: long(500),
      turn: "  the turn  ",
      closing_image: "light under the door",
      couplets: Array.from({ length: 10 }, (_, index) => ({
        family: `F${String(index)}${long(60)}`,
        end_words: ["raat", "baat", "saath", "haath", "zaat", "maat", "ghaat", long(50)],
        punchline: index === 1,
        internal_rhyme: long(120),
      })),
    };
    const parsed = planOutput.safeParse(raw);
    expect(parsed.success).toBe(true);
    if (!parsed.success) return;
    const plan = clampPlan(parsed.data);
    expect(plan.angle).toHaveLength(300);
    expect(plan.turn).toBe("the turn");
    expect(plan.couplets).toHaveLength(8);
    expect(plan.couplets[0]?.family).toHaveLength(40);
    expect(plan.couplets[0]?.end_words).toEqual(["raat", "baat", "saath", "haath", "zaat", "maat"]);
    expect(plan.couplets[0]?.internal_rhyme).toHaveLength(80);
    expect(plan.couplets[1]?.punchline).toBe(true);
  });

  it("still refuses a plan with no couplets", () => {
    expect(
      planOutput.safeParse({ angle: "a", turn: "b", closing_image: "c", couplets: [] }).success,
    ).toBe(false);
  });
});

describe("judge and rewrite bounds", () => {
  it("keeps judge scores on the 0 to 1 scale", () => {
    expect(judgeScore(7)).toBe(0.7);
    expect(judgeScore(14)).toBe(1);
    expect(judgeScore(-2)).toBe(0);
  });

  it("trims notes and rewrites to size", () => {
    expect(judgeNote("  ")).toBeNull();
    expect(judgeNote(long(400))).toHaveLength(300);
    expect(rewriteText(`  ${long(400)}  `)).toHaveLength(300);
  });
});
