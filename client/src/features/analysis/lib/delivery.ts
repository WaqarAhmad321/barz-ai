import type { TakeAnalysis, TakeAnalysisState } from "@barz/shared";

export type PerformedBar = TakeAnalysis["bars"][number];
export type WordTiming = TakeAnalysis["words"][number];
export type Pause = TakeAnalysis["pauses"][number];
export type BarClass = PerformedBar["bar_class"];
export type TickTone = "on" | "early" | "late" | "unknown";

const DRIFT_NOTE_MS_PER_BEAT = 10;
const STEPS_PER_BEAT = 4;

interface ClassInfo {
  readonly glyph: string;
  readonly label: string;
  readonly tone: TickTone;
}

const CLASSES: Record<BarClass, ClassInfo> = {
  in_pocket: { glyph: "●", label: "In the pocket", tone: "on" },
  slightly_ahead: { glyph: "◀", label: "Slightly ahead", tone: "early" },
  rushed: { glyph: "◀", label: "Rushed", tone: "early" },
  slightly_behind: { glyph: "▶", label: "Slightly behind", tone: "late" },
  late: { glyph: "▶", label: "Late", tone: "late" },
  unknown: { glyph: "?", label: "Not enough to time", tone: "unknown" },
};

export function classInfo(barClass: BarClass): ClassInfo {
  return CLASSES[barClass];
}

function ms(value: number): string {
  return `${String(Math.round(Math.abs(value)))} ms`;
}

// The bar's plain-language note: how it sat, then drift and syllables when they stand out.
export function barNote(bar: PerformedBar): string {
  const parts: string[] = [];
  const rel = bar.mean_rel_ms;
  if (bar.bar_class === "unknown" || rel === null) {
    parts.push("Too few clear words to time this bar.");
  } else if (bar.bar_class === "in_pocket") {
    parts.push("In the pocket.");
  } else {
    const direction = rel < 0 ? "early" : "late";
    parts.push(`${classInfo(bar.bar_class).label}, about ${ms(rel)} ${direction}.`);
  }
  const drift = bar.drift_ms_per_beat;
  if (drift !== null && Math.abs(drift) >= DRIFT_NOTE_MS_PER_BEAT) {
    parts.push(drift < 0 ? "Gets earlier through the bar." : "Gets later through the bar.");
  }
  if (bar.syllable_flag && bar.written !== null) {
    parts.push(
      `Delivered ${String(bar.delivered)} syllables against ${String(bar.written)} written.`,
    );
  }
  return parts.join(" ");
}

export function barTitle(bar: PerformedBar, index: number): string {
  const number = bar.measure === null ? `Bar ${String(index + 1)}` : `Bar ${String(bar.measure)}`;
  return bar.occurrence > 1 ? `${number} (take ${String(bar.occurrence)})` : number;
}

// A word against the take's own pocket: inside the tolerance it is on the beat.
export function tickTone(
  word: Pick<WordTiming, "deviation_ms">,
  pocketMs: number | null,
  toleranceMs: number | null,
): TickTone {
  if (word.deviation_ms === null || toleranceMs === null) {
    return "unknown";
  }
  const rel = word.deviation_ms - (pocketMs ?? 0);
  if (Math.abs(rel) <= toleranceMs) {
    return "on";
  }
  return rel < 0 ? "early" : "late";
}

export function wordsOf(words: readonly WordTiming[], bar: PerformedBar): WordTiming[] {
  return words.filter((word) => word.bar_ref === bar.ref && word.occurrence === bar.occurrence);
}

// Take time to beat time, read from the words the delivery stage placed.
export function offsetOf(words: readonly WordTiming[]): number {
  const word = words[0];
  return word === undefined ? 0 : word.beat_time_ms - word.timing_point_ms;
}

export interface RowSpan {
  readonly startMs: number;
  readonly endMs: number;
  readonly beatLines: number[];
  readonly stepLines: number[];
  readonly beatMs: number | null;
}

// A bar row runs from the beat before its first sound to the beat after its last, in beat
// time, with a line per beat and per sixteenth; without a grid it spans the bar's own time.
export function rowSpan(bar: PerformedBar, offsetMs: number, beats: readonly number[]): RowSpan {
  const start = bar.start_ms + offsetMs;
  const end = bar.end_ms + offsetMs;
  const before = beats.filter((beat) => beat <= start).at(-1);
  const after = beats.find((beat) => beat >= end);
  if (before === undefined || after === undefined || after <= before) {
    return {
      startMs: start,
      endMs: Math.max(end, start + 1),
      beatLines: [],
      stepLines: [],
      beatMs: null,
    };
  }
  const beatLines = beats.filter((beat) => beat >= before && beat <= after);
  const stepLines = beatLines.slice(0, -1).flatMap((beat, index) => {
    const next = beatLines[index + 1] ?? beat;
    return Array.from(
      { length: STEPS_PER_BEAT - 1 },
      (_, step) => beat + ((next - beat) * (step + 1)) / STEPS_PER_BEAT,
    );
  });
  const beatMs = beatLines.length > 1 ? (after - before) / (beatLines.length - 1) : null;
  return { startMs: before, endMs: after, beatLines, stepLines, beatMs };
}

export function breathsIn(pauses: readonly Pause[], span: RowSpan, offsetMs: number): Pause[] {
  return pauses.filter((pause) => {
    const at = pause.start_ms + offsetMs;
    return pause.kind === "breath" && at >= span.startMs && at <= span.endMs;
  });
}

const STAGES: Record<NonNullable<TakeAnalysisState["progress"]>["stage"], string> = {
  waiting_for_beat: "Waiting for the beat's analysis",
  signal: "Measuring the recording",
  align: "Matching lyrics to your voice",
  delivery: "Timing every word",
  analyze: "Analysing",
};

export function stageLabel(stage: keyof typeof STAGES): string {
  return STAGES[stage];
}

export const PROGRESS_STEPS = (["signal", "align", "delivery"] as const).map((id) => ({
  id,
  label: STAGES[id],
}));

const FALLBACK: Record<NonNullable<TakeAnalysis["alignment"]["failure_reason"]>, string> = {
  low_coverage:
    "Lyrics couldn't be matched to this take, so timing is shown per musical bar from the sound alone.",
  no_lyrics:
    "This take has no lyrics pinned, so timing is shown per musical bar from the sound alone.",
  role_adlib:
    "Ad-libs aren't matched to lyrics, so timing is shown per musical bar from the sound alone.",
  model_error:
    "The lyric matcher wasn't available, so timing is shown per musical bar from the sound alone.",
};

export function fallbackNote(analysis: TakeAnalysis): string | null {
  const reason = analysis.alignment.failure_reason;
  return reason === null ? null : FALLBACK[reason];
}

const STALE: Record<TakeAnalysisState["stale_reasons"][number], string> = {
  offset_changed: "the take was nudged",
  grid_changed: "the beat's grid changed",
  lyrics_changed: "the pinned lyrics changed",
  role_changed: "the take's role changed",
  beat_changed: "the take's beat changed",
};

export function staleNote(reasons: TakeAnalysisState["stale_reasons"]): string | null {
  if (reasons.length === 0) {
    return null;
  }
  return `Updating because ${reasons.map((reason) => STALE[reason]).join(" and ")}.`;
}
