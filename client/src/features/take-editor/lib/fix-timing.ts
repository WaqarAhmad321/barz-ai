import type { TakeAnalysis } from "@barz/shared";
import { movedBy, moveRegion, regionEnd, splitRegion, type Edit } from "./edit-model";
import { EDIT_SAMPLE_RATE } from "./schedule";
import { quietestBetween, type WaveSummary } from "./wave-summary";

const SAMPLES_PER_MS = EDIT_SAMPLE_RATE / 1000;
const MIN_WORDS = 3;
// The analyser itself calls a bar late or rushed past twice its tolerance.
const CLEARLY_OFF_TOLERANCES = 2;

type TimedAnalysis = Pick<TakeAnalysis, "bars" | "summary">;

export interface OffBeatBar {
  // Inside the take's audio, in samples, cut where the voice is quietest between two bars.
  readonly source_start: number;
  readonly source_end: number;
  // How far to move it to sit with the rest of the take; positive is later.
  readonly shift: number;
}

// The bars the take's analysis measured clearly early or late, with where to cut each one. As on
// the analysis page, that is against the artist's own pocket: a take that is late as a whole needs
// a nudge, not cuts.
export function offBeatBars(analysis: TimedAnalysis, wave: WaveSummary, takeLength: number) {
  const tolerance = analysis.summary.tolerance_ms;
  if (tolerance === null) {
    return [];
  }
  const bars = [...analysis.bars].sort((a, b) => a.start_ms - b.start_ms);
  return bars.flatMap((bar, index): OffBeatBar[] => {
    const off = bar.mean_rel_ms;
    if (
      off === null ||
      bar.bar_class === "unknown" ||
      bar.confident_words < MIN_WORDS ||
      Math.abs(off) < CLEARLY_OFF_TOLERANCES * tolerance
    ) {
      return [];
    }
    const before = bars[index - 1];
    const after = bars[index + 1];
    return [
      {
        source_start:
          before === undefined
            ? 0
            : quietestBetween(wave, before.end_ms * SAMPLES_PER_MS, bar.start_ms * SAMPLES_PER_MS),
        source_end:
          after === undefined
            ? takeLength
            : quietestBetween(wave, bar.end_ms * SAMPLES_PER_MS, after.start_ms * SAMPLES_PER_MS),
        shift: Math.round(-off * SAMPLES_PER_MS),
      },
    ];
  });
}

// Bars the artist already cut into, moved or deleted are left alone.
function holderOf(edit: Edit, bar: OffBeatBar) {
  return edit.regions.find(
    (region) =>
      movedBy(edit, region) === 0 &&
      region.source <= bar.source_start &&
      region.source + region.length >= bar.source_end,
  );
}

export function fixableBars(edit: Edit, bars: readonly OffBeatBar[]): OffBeatBar[] {
  return bars.filter((bar) => holderOf(edit, bar) !== undefined);
}

// Cuts each bar out and moves it back in time, as ordinary regions.
export function fixTiming(edit: Edit, bars: readonly OffBeatBar[]): Edit {
  return bars.reduce((current, bar) => {
    const holder = holderOf(current, bar);
    if (holder === undefined) {
      return current;
    }
    const start = current.take.start + bar.source_start;
    const end = current.take.start + bar.source_end;
    const headless = start === holder.start ? null : splitRegion(current, holder.id, start);
    if (headless === null && start !== holder.start) {
      return current;
    }
    const id = headless?.right_id ?? holder.id;
    const cut = headless?.edit ?? current;
    const tailless = end === regionEnd(holder) ? cut : splitRegion(cut, id, end)?.edit;
    return tailless === undefined ? current : moveRegion(tailless, id, start + bar.shift);
  }, edit);
}
