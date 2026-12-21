import { z } from "zod";
import type { ToolSpec } from "../prompts/tools.js";
import type { BarScore } from "./score.js";

const SECOND_MS = 1000;
const PLAN_FIELD_MAX = 300;
const COUPLETS_MAX = 8;
const NOTE_MAX = 300;
const BAR_TEXT_MAX = 300;
const JUDGE_SCALE = 10;

// Effort is fixed per stage so the cached prefix stays stable (L-AI-05).
export const STAGE_SPECS = {
  plan: { effort: "low", max_tokens: 4000, timeout_ms: 60 * SECOND_MS, default_directions: 1 },
  draft: {
    effort: "medium",
    max_tokens: 10000,
    timeout_ms: 110 * SECOND_MS,
    default_directions: 1,
  },
  judge: { effort: "low", max_tokens: 6000, timeout_ms: 60 * SECOND_MS, default_directions: 1 },
  rewrite: { effort: "low", max_tokens: 3000, timeout_ms: 60 * SECOND_MS, default_directions: 1 },
} as const satisfies Record<string, ToolSpec>;

// Structured output does not enforce lengths or item counts, so the plan schema only asks for
// shape and the plan is cut to size after parsing (clampPlan); a long field never fails the loop.
const planField = z.string().min(1);

export const planOutput = z.strictObject({
  angle: planField.describe("The specific frame of the piece, in one sentence"),
  turn: planField.describe("Where and how it turns or reframes"),
  closing_image: planField.describe("The image or line it closes on"),
  couplets: z
    .array(
      z.strictObject({
        family: z.string().min(1).describe("The family id (F1…) or a new end sound"),
        end_words: z.array(z.string().min(1)).min(1).describe("3 to 6 candidate end words"),
        punchline: z.boolean().describe("A punchline or twist lands in this couplet"),
        internal_rhyme: z.string().describe("The sound to echo inside the bars"),
      }),
    )
    .min(1)
    .describe("One entry per couplet, at most 8"),
});
export type PlanOutput = z.infer<typeof planOutput>;

export const judgeOutput = z.strictObject({
  drafts: z
    .array(
      z.strictObject({
        draft: z.string().min(1).describe("The draft letter"),
        bars: z.array(
          z.strictObject({
            bar: z.number().int(),
            score: z.number().describe(`0 to ${String(JUDGE_SCALE)}`),
            note: z.string().nullable(),
          }),
        ),
      }),
    )
    .min(1),
});
export type JudgeOutput = z.infer<typeof judgeOutput>;

export const rewriteOutput = z.strictObject({
  bars: z
    .array(
      z.strictObject({
        bar: z.number().int(),
        text: z.string().min(1),
      }),
    )
    .min(1),
});
export type RewriteOutput = z.infer<typeof rewriteOutput>;

export const JUDGE_MAX = JUDGE_SCALE;

// Bounds the judge and rewrite schemas leave out (structured output ignores them), applied in code.
export const judgeScore = (score: number) =>
  Math.min(JUDGE_SCALE, Math.max(0, score)) / JUDGE_SCALE;
export const judgeNote = (note: string | null) =>
  note === null ? null : note.trim().slice(0, NOTE_MAX) || null;
export const rewriteText = (text: string) => text.trim().slice(0, BAR_TEXT_MAX);

// Different openings for the three drafts, so they don't converge on one verse.
export const ANGLE_SEEDS: readonly string[] = [
  "Open inside one specific moment (an hour, a place, an action) and move in scenes.",
  "Run it as a message to one person, and hold one fact back for a late reveal.",
  "Lead with the flex or the claim, then pay for it with one specific cost.",
];

export function planTask(input: {
  tool: string;
  barCount: number;
  syllableTarget: number;
  families: string;
}): string {
  return `<writer_stage>plan</writer_stage>
Plan the ${input.tool} before anyone writes it. Do not write lyrics yet.
Give the angle (a specific frame, not a topic), the turn and the closing image. Then lay out ${String(Math.ceil(input.barCount / 2))} couplets for ${String(input.barCount)} bars: for each, an end-sound family and 3 to 6 end words. Take families and end words from the engine's list below; prefer the multisyllabic ones; a new family only when none fits. Mark the couplets where a punchline or twist lands (at least one in every two couplets of a verse), and name a sound to echo inside the bars. Never reuse an end word.
Each bar is about ${String(input.syllableTarget)} syllables.

Engine rhyme families:
${input.families}`;
}

const FAMILY_MAX = 40;
const END_WORDS_MAX = 6;
const END_WORD_MAX = 40;
const INTERNAL_RHYME_MAX = 80;

const cut = (text: string, max: number) => text.trim().slice(0, max);

export function clampPlan(plan: PlanOutput): PlanOutput {
  return {
    angle: cut(plan.angle, PLAN_FIELD_MAX),
    turn: cut(plan.turn, PLAN_FIELD_MAX),
    closing_image: cut(plan.closing_image, PLAN_FIELD_MAX),
    couplets: plan.couplets.slice(0, COUPLETS_MAX).map((couplet) => ({
      family: cut(couplet.family, FAMILY_MAX),
      end_words: couplet.end_words.slice(0, END_WORDS_MAX).map((word) => cut(word, END_WORD_MAX)),
      punchline: couplet.punchline,
      internal_rhyme: cut(couplet.internal_rhyme, INTERNAL_RHYME_MAX),
    })),
  };
}

export function planText(plan: PlanOutput): string {
  const couplets = plan.couplets
    .map(
      (couplet, index) =>
        `Couplet ${String(index + 1)}: family ${couplet.family}; end words ${couplet.end_words.join(", ")}; internal ${couplet.internal_rhyme || "-"}${couplet.punchline ? "; PUNCHLINE here" : ""}`,
    )
    .join("\n");
  return `Angle: ${plan.angle}\nTurn: ${plan.turn}\nClosing image: ${plan.closing_image}\n${couplets}`;
}

export function draftTask(input: { plan: string; seed: string; syllableTarget: number }): string {
  return `<writer_stage>draft</writer_stage>
Write exactly one direction (this overrides any number of directions asked above), following this plan:
${input.plan}

Angle seed for this draft: ${input.seed}
Hold the plan's end words (or engine rhymes of the same family), land every punchline it marks, and keep each bar near ${String(input.syllableTarget)} syllables. Bars, not sentences: cut narration and filler words (QB-00).`;
}

export function judgeTask(drafts: readonly { letter: string; lines: readonly string[] }[]): string {
  const blocks = drafts
    .map(
      (draft) =>
        `Draft ${draft.letter}:\n${draft.lines.map((line, index) => `${String(index + 1)}. ${line}`).join("\n")}`,
    )
    .join("\n\n");
  return `<writer_stage>judge</writer_stage>
Judge these drafts as a strict rap editor. Score every bar of every draft from 0 to ${String(JUDGE_SCALE)} on the quality bar: is it a bar and not prose (QB-00), does it carry a punchline, twist or quotable thought where one belongs, is it specific rather than generic (CR-02, CR-03), is it free of cliché (QB-08), does the Urdu-English blend play rather than fill (QB-05), and does it sit in the pocket (QB-01). For any bar under 6, give one short note saying what to fix; otherwise the note is null. Judge the words only; the drafts are anonymous and in no order.

${blocks}`;
}

export function rewriteTask(input: {
  lines: readonly string[];
  weak: readonly { bar: number; engine: BarScore | undefined; note: string | null }[];
  syllableTarget: number;
}): string {
  const numbered = input.lines.map((line, index) => `${String(index + 1)}. ${line}`).join("\n");
  const notes = input.weak
    .map((weak) => {
      const reasons: string[] = [];
      if (weak.note !== null) {
        reasons.push(weak.note);
      }
      const parts = weak.engine?.parts;
      if (parts !== undefined && parts.rhyme < 0.7) {
        reasons.push("the end word doesn't rhyme with its couplet");
      }
      if (parts !== undefined && parts.internal < 0.34) {
        reasons.push("no internal rhyme");
      }
      if ((weak.engine?.fillers.length ?? 0) > 0) {
        reasons.push(`narration filler (${weak.engine?.fillers.join(", ") ?? ""})`);
      }
      return `Bar ${String(weak.bar)}: ${reasons.join("; ") || "make it hit harder"}`;
    })
    .join("\n");
  return `<writer_stage>rewrite</writer_stage>
Here is the winning draft:
${numbered}

Rewrite only these bars, keeping the meaning and the couplet's end rhyme, about ${String(input.syllableTarget)} syllables each:
${notes}
Return each rewritten bar with its number.`;
}
