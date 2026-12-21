// Flow study maths for an acapella: how dense the syllables are and where they sit against the
// sixteenth-note grid. Pure, so the unit tests pin every number.

const SIXTEENTHS_PER_BEAT = 4;
const MS_PER_MINUTE = 60_000;
const HUNDREDTHS = 100;

export interface Span {
  start_ms: number;
  end_ms: number;
}

export interface FlowInput {
  bpm: number;
  // The beat grid in the track's time; outside it the grid repeats at the tempo's period.
  beats_ms: readonly number[];
  onsets_ms: readonly number[];
  active_spans: readonly Span[];
}

export interface FlowMetrics {
  syllable_count: number;
  syllables_per_beat: number | null;
  pocket_ms: number | null;
  tightness_ms: number | null;
}

export function median(values: readonly number[]): number | null {
  if (values.length === 0) return null;
  const sorted = [...values].sort((a, b) => a - b);
  const middle = Math.floor(sorted.length / 2);
  const upper = sorted[middle] ?? 0;
  return sorted.length % 2 === 1 ? upper : ((sorted[middle - 1] ?? 0) + upper) / 2;
}

// The beat that starts the interval holding `onsetMs`, and that interval's length.
function beatIntervalOf(
  onsetMs: number,
  beatsMs: readonly number[],
  periodMs: number,
): { start: number; length: number } {
  const first = beatsMs[0];
  const last = beatsMs.at(-1);
  if (first === undefined || last === undefined || onsetMs < first || onsetMs >= last) {
    const anchor = first === undefined ? 0 : onsetMs < first ? first : (last ?? first);
    return {
      start: anchor + Math.floor((onsetMs - anchor) / periodMs) * periodMs,
      length: periodMs,
    };
  }
  let index = 0;
  while ((beatsMs[index + 1] ?? Infinity) <= onsetMs) index += 1;
  const start = beatsMs[index] ?? first;
  return { start, length: (beatsMs[index + 1] ?? start + periodMs) - start };
}

// Signed distance from the nearest sixteenth note: positive is behind the grid (laid back).
export function sixteenthOffsetMs(
  onsetMs: number,
  beatsMs: readonly number[],
  periodMs: number,
): number {
  const { start, length } = beatIntervalOf(onsetMs, beatsMs, periodMs);
  const step = length / SIXTEENTHS_PER_BEAT;
  return onsetMs - (start + Math.round((onsetMs - start) / step) * step);
}

const roundHundredths = (value: number) => Math.round(value * HUNDREDTHS) / HUNDREDTHS;

// Outside this range a rap tempo is almost always a double- or half-time reading (an isolated
// drums stem may carry only off-beat hats, or only the backbeat), so the grid is halved or
// doubled until it fits.
export const RAP_TEMPO_MAX_BPM = 160;
export const RAP_TEMPO_MIN_BPM = 60;

const halved = (beats: readonly number[]) => beats.filter((_, index) => index % 2 === 0);

const doubled = (beats: readonly number[]) =>
  beats.flatMap((beat, index) => {
    const next = beats[index + 1];
    return next === undefined ? [beat] : [beat, (beat + next) / 2];
  });

export function foldToRapTempo(
  bpm: number,
  beatsMs: readonly number[],
): { bpm: number; beats_ms: number[] } {
  let folded = { bpm, beats_ms: [...beatsMs] };
  while (folded.bpm > RAP_TEMPO_MAX_BPM && folded.beats_ms.length >= 4) {
    folded = { bpm: folded.bpm / 2, beats_ms: halved(folded.beats_ms) };
  }
  while (folded.bpm > 0 && folded.bpm < RAP_TEMPO_MIN_BPM && folded.beats_ms.length >= 2) {
    folded = { bpm: folded.bpm * 2, beats_ms: doubled(folded.beats_ms) };
  }
  return folded;
}

export function flowMetrics(input: FlowInput): FlowMetrics {
  const count = input.onsets_ms.length;
  const periodMs = MS_PER_MINUTE / input.bpm;
  const activeMs = input.active_spans.reduce(
    (total, span) => total + Math.max(0, span.end_ms - span.start_ms),
    0,
  );
  const offsets = input.onsets_ms.map((onset) =>
    sixteenthOffsetMs(onset, input.beats_ms, periodMs),
  );
  const pocket = median(offsets);
  const tightness =
    pocket === null ? null : median(offsets.map((offset) => Math.abs(offset - pocket)));
  return {
    syllable_count: count,
    syllables_per_beat: activeMs > 0 ? roundHundredths(count / (activeMs / periodMs)) : null,
    pocket_ms: pocket === null ? null : Math.round(pocket),
    tightness_ms: tightness === null ? null : Math.round(tightness),
  };
}
