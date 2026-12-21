import type { Suggestion, WriterLoopReport } from "@barz/shared";

type StageFailure = WriterLoopReport["stages_failed"][number];

const FAILURE_NOTES: Record<StageFailure, string> = {
  plan: "The rhyme plan didn't come back, so one direct draft was written.",
  write: "Some drafts didn't come back.",
  judge: "The judge didn't answer, so rhyme and flow scores alone picked the winner.",
  rewrite: "The bar fixes didn't come back, so the winner is as first written.",
  timeout: "The loop ran out of time and kept the best draft it had.",
};

export interface WinExplanation {
  readonly plan: WriterLoopReport["plan"];
  readonly drafts: readonly {
    readonly direction_index: number;
    readonly label: string;
    readonly score_pct: number;
    readonly is_winner: boolean;
  }[];
  readonly rewrites: WriterLoopReport["rewritten"];
  readonly notes: readonly { readonly bar: number; readonly note: string }[];
  readonly failures: readonly string[];
}

export function scorePercent(total: number): number {
  return Math.round(total * 100);
}

// What the "Why this won" view shows, or null for a suggestion the loop didn't make.
export function explainWin(suggestion: Suggestion): WinExplanation | null {
  const report = suggestion.writer_loop;
  if (report === null) {
    return null;
  }
  const winner = report.drafts.find((draft) => draft.direction_index === report.winner);
  return {
    plan: report.plan,
    drafts: report.drafts.map((draft) => ({
      direction_index: draft.direction_index,
      label:
        suggestion.directions.find((direction) => direction.index === draft.direction_index)
          ?.label ?? `Draft ${String(draft.direction_index + 1)}`,
      score_pct: scorePercent(draft.total),
      is_winner: draft.direction_index === report.winner,
    })),
    rewrites: report.rewritten,
    notes: (winner?.bars ?? []).flatMap((bar) =>
      bar.note === null || bar.note === "" ? [] : [{ bar: bar.bar, note: bar.note }],
    ),
    failures: report.stages_failed.map((stage) => FAILURE_NOTES[stage]),
  };
}

// Directions after the winner, in rank order; a fallback or single draft has none.
export function runnerUps(suggestion: Suggestion): Suggestion["directions"] {
  return suggestion.writer_loop === null
    ? []
    : suggestion.directions.filter(
        (direction) => direction.index !== suggestion.writer_loop?.winner,
      );
}
