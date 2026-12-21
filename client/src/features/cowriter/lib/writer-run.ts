import { WRITER_DRAFTS, type Suggestion, type WriterStreamEvent } from "@barz/shared";

export type WriterStep = "planning" | "writing" | "judging" | "rewriting";
export type StepStatus = "waiting" | "active" | "complete" | "skipped";
export type WriterPhase = "running" | "done" | "failed" | "stopped";

export interface WriterRunState {
  readonly phase: WriterPhase;
  readonly reached: readonly WriterStep[];
  readonly drafts_done: number;
  readonly drafts_total: number;
  readonly rewriting_bars: readonly number[];
  readonly suggestion: Suggestion | null;
  readonly error: string | null;
}

export const WRITER_STEPS: readonly WriterStep[] = ["planning", "writing", "judging", "rewriting"];

export const STEP_LABELS: Record<WriterStep, string> = {
  planning: "Planning rhymes",
  writing: "Writing drafts",
  judging: "Judging",
  rewriting: "Fixing bars",
};

export function startWriterRun(): WriterRunState {
  return {
    phase: "running",
    reached: [],
    drafts_done: 0,
    drafts_total: WRITER_DRAFTS,
    rewriting_bars: [],
    suggestion: null,
    error: null,
  };
}

function reach(state: WriterRunState, step: WriterStep): readonly WriterStep[] {
  return state.reached.includes(step) ? state.reached : [...state.reached, step];
}

export function applyWriterEvent(state: WriterRunState, event: WriterStreamEvent): WriterRunState {
  switch (event.event) {
    case "planning":
      return { ...state, reached: reach(state, "planning") };
    case "writing":
      return {
        ...state,
        reached: reach(state, "writing"),
        drafts_done: event.data.done,
        drafts_total: event.data.total,
      };
    case "judging":
      return { ...state, reached: reach(state, "judging") };
    case "rewriting":
      return { ...state, reached: reach(state, "rewriting"), rewriting_bars: event.data.bars };
    case "done":
      return { ...state, phase: "done", suggestion: event.data.suggestion };
    case "error":
      return { ...state, phase: "failed", error: event.data.detail };
  }
}

export function failWriterRun(state: WriterRunState, detail: string): WriterRunState {
  return { ...state, phase: "failed", error: detail };
}

export function stopWriterRun(state: WriterRunState): WriterRunState {
  return { ...state, phase: "stopped" };
}

export function isWriterRunning(state: WriterRunState | null): boolean {
  return state !== null && state.phase === "running";
}

// While running, the latest reached step is active and the earlier ones are complete. On done, a
// step the loop never reached (a skipped stage, or the single-pass fallback) shows as skipped.
export function stepStatus(state: WriterRunState, step: WriterStep): StepStatus {
  const position = state.reached.indexOf(step);
  if (state.phase === "done") {
    return position >= 0 ? "complete" : "skipped";
  }
  if (position < 0) {
    return "waiting";
  }
  const latest = WRITER_STEPS.findLast((candidate) => state.reached.includes(candidate));
  return step === latest && state.phase === "running" ? "active" : "complete";
}

// "Fixing bars 3, 4" and "Writing drafts (2/3)": the line shown beside a step.
export function stepDetail(state: WriterRunState, step: WriterStep): string {
  if (step === "writing" && state.reached.includes("writing")) {
    return `(${String(state.drafts_done)}/${String(state.drafts_total)})`;
  }
  if (step === "rewriting" && state.rewriting_bars.length > 0) {
    return state.rewriting_bars.join(", ");
  }
  return "";
}
