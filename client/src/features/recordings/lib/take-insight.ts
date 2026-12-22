import type { TakeAnalysis, TakePage } from "@barz/shared";
import { tickTone, type TickTone } from "@/shared/studio/tick-tone";

type PerformedBar = TakeAnalysis["bars"][number];
type TakeSummary = NonNullable<TakePage["items"][number]["analysis"]>;

export interface InsightTick {
  readonly id: string;
  // Where the word lands in its bar, 0..1.
  readonly at: number;
  readonly tone: TickTone;
}

export interface TakeInsight {
  readonly text: string;
  // The words of the bar the text is about; empty when it is about the whole take.
  readonly ticks: readonly InsightTick[];
}

const OFF_POCKET = new Set<PerformedBar["bar_class"]>([
  "slightly_ahead",
  "slightly_behind",
  "rushed",
  "late",
]);

function barName(analysis: TakeAnalysis, bar: PerformedBar): string {
  return `Bar ${String(bar.measure ?? analysis.bars.indexOf(bar) + 1)}`;
}

function sideOf(ms: number): string {
  return ms < 0 ? "early" : "late";
}

function barTicks(analysis: TakeAnalysis, bar: PerformedBar): InsightTick[] {
  const words = analysis.words.filter(
    (word) => word.bar_ref === bar.ref && word.occurrence === bar.occurrence,
  );
  const length = bar.end_ms - bar.start_ms;
  if (length <= 0) {
    return [];
  }
  const { pocket_ms, tolerance_ms } = analysis.summary;
  return words.map((word) => ({
    id: `${word.bar_ref}-${String(word.occurrence)}-${String(word.index)}`,
    at: Math.min(1, Math.max(0, (word.timing_point_ms - bar.start_ms) / length)),
    tone: tickTone(word, pocket_ms, tolerance_ms),
  }));
}

// The take in one line from the list's own summary.
export function summaryInsight(summary: Pick<TakeSummary, "pocket_ms" | "tightness_ms">): string {
  const { pocket_ms: pocket, tightness_ms: tightness } = summary;
  if (pocket === null) {
    return "Analysed. Not enough clear timing to call.";
  }
  const off = Math.round(Math.abs(pocket));
  const sits = off === 0 ? "Sits on the beat" : `Sits ${String(off)} ms ${sideOf(pocket)}`;
  return tightness === null ? sits : `${sits}, tight to ${String(Math.round(tightness))} ms`;
}

// The one thing worth hearing first: the bar furthest off the take's pocket, then a double's
// match with the main, then a breath inside a bar, then how the whole take sits.
export function takeInsight(analysis: TakeAnalysis): TakeInsight {
  const off = analysis.bars
    .filter((bar) => OFF_POCKET.has(bar.bar_class) && bar.mean_rel_ms !== null)
    .sort((a, b) => Math.abs(b.mean_rel_ms ?? 0) - Math.abs(a.mean_rel_ms ?? 0))[0];
  if (off !== undefined) {
    const rel = off.mean_rel_ms ?? 0;
    return {
      text: `${barName(analysis, off)} lands about ${String(Math.round(Math.abs(rel)))} ms ${sideOf(rel)}`,
      ticks: barTicks(analysis, off),
    };
  }
  const matched = analysis.double_sync?.within_30ms_pct ?? null;
  if (matched !== null) {
    return {
      text: `${String(Math.round(matched))}% of words within 30 ms of the main`,
      ticks: [],
    };
  }
  const breath = analysis.bars.find((bar) => bar.mid_bar_breaths > 0);
  if (breath !== undefined) {
    return {
      text: `Breath in the middle of ${barName(analysis, breath).toLowerCase()}`,
      ticks: [],
    };
  }
  return { text: summaryInsight(analysis.summary), ticks: [] };
}
