import type { AnalyzedToken } from "./bar.js";
import type { Consonant } from "./phones.js";
import {
  BEATS_PER_BAR,
  DENSE_WORD_COUNT,
  DENSE_WORD_SYLLABLES,
  HARD_JUNCTION_CONSONANTS,
  OUTLIER_MEDIAN_SHARE,
  OUTLIER_MIN_DIFF,
  OUTLIER_MIN_SECTION_BARS,
  RATE_CROWDED,
  RATE_QUICK,
} from "./weights.js";

export type Subdivision =
  "quarter notes" | "eighth notes" | "triplets" | "sixteenths" | "thirty-seconds";
export type TempoClass = "relaxed" | "steady" | "quick" | "crowded";

export interface Pace {
  readonly per_beat: number;
  readonly subdivision: Subdivision;
  readonly rate: number;
  readonly tempo_class: TempoClass;
}

export type DeliveryFlag = "crowded" | "quick" | "hard_junction" | "dense";

export interface Junction {
  readonly a: number;
  readonly b: number;
  readonly consonants: number;
}

export interface SectionMetrics {
  readonly syllables: readonly number[];
  readonly median: number;
  readonly std: number;
  readonly cv: number;
  readonly outliers: readonly number[];
  readonly rhyme_density: number;
}

const RELAXED_RATE = 4;
const FRICATIVES: ReadonlySet<Consonant> = new Set([
  "X",
  "GH",
  "F",
  "V",
  "S",
  "Z",
  "SH",
  "ZH",
  "CH",
  "JH",
  "TH",
  "DH",
]);

function round(value: number, places = 1): number {
  const factor = 10 ** places;
  return Math.round(value * factor) / factor;
}

export function median(values: readonly number[]): number {
  if (values.length === 0) return 0;
  const sorted = [...values].sort((a, b) => a - b);
  const middle = Math.floor(sorted.length / 2);
  const upper = sorted[middle] ?? 0;
  return sorted.length % 2 === 0 ? ((sorted[middle - 1] ?? 0) + upper) / 2 : upper;
}

function subdivisionOf(perBeat: number): Subdivision {
  if (perBeat < 1.5) return "quarter notes";
  if (perBeat < 2.5) return "eighth notes";
  if (perBeat < 3.5) return "triplets";
  if (perBeat < 5) return "sixteenths";
  return "thirty-seconds";
}

/** Pace at a tempo (FR-LYR-12): one lyric bar to one 4/4 bar, so syllables over four per beat and per-beat times BPM over sixty per second. */
export function paceOf(syllables: number, bpm: number): Pace {
  const perBeat = syllables / BEATS_PER_BAR;
  const rate = (perBeat * bpm) / 60;
  const tempo: TempoClass =
    rate > RATE_CROWDED
      ? "crowded"
      : rate > RATE_QUICK
        ? "quick"
        : rate >= RELAXED_RATE
          ? "steady"
          : "relaxed";
  return {
    per_beat: round(perBeat, 2),
    subdivision: subdivisionOf(perBeat),
    rate: round(rate, 2),
    tempo_class: tempo,
  };
}

export function outlierLimit(sectionMedian: number): number {
  return Math.max(OUTLIER_MIN_DIFF, OUTLIER_MEDIAN_SHARE * sectionMedian);
}

export function sectionMetrics(counts: readonly number[], rhymedSyllables: number): SectionMetrics {
  const present = counts.filter((count) => count > 0);
  const mid = median(present);
  const mean =
    present.length === 0 ? 0 : present.reduce((sum, value) => sum + value, 0) / present.length;
  const variance =
    present.length === 0
      ? 0
      : present.reduce((sum, value) => sum + (value - mean) ** 2, 0) / present.length;
  const std = Math.sqrt(variance);
  const outliers =
    present.length >= OUTLIER_MIN_SECTION_BARS
      ? counts.flatMap((count, index) =>
          count > 0 && Math.abs(count - mid) >= outlierLimit(mid) ? [index] : [],
        )
      : [];
  const total = present.reduce((sum, value) => sum + value, 0);
  return {
    syllables: counts,
    median: round(mid),
    std: round(std, 2),
    cv: mean === 0 ? 0 : round(std / mean, 2),
    outliers,
    rhyme_density: total === 0 ? 0 : round(Math.min(1, rhymedSyllables / total), 2),
  };
}

/** Consonants met between the last vowel of one word and the first vowel of the next; two different fricatives in the gap add one, because they are the clusters artists stumble on (`sakht shart`). */
export function junctionWeight(left: AnalyzedToken, right: AnalyzedToken): number {
  const leftLast = left.pron?.syllables.at(-1);
  const rightFirst = right.pron?.syllables[0];
  if (leftLast === undefined || rightFirst === undefined) return 0;
  const gap = [...leftLast.coda, ...rightFirst.onset];
  const fricatives = new Set(gap.filter((phone) => FRICATIVES.has(phone)));
  return gap.length + (fricatives.size >= 2 ? 1 : 0);
}

export function hardJunctions(tokens: readonly AnalyzedToken[]): Junction[] {
  const words = tokens
    .map((token, index) => ({ token, index }))
    .filter(({ token }) => token.kind === "word" && token.pron !== null && token.lang !== "ur");
  const out: Junction[] = [];
  for (let position = 1; position < words.length; position++) {
    const left = words[position - 1];
    const right = words[position];
    if (left === undefined || right === undefined) continue;
    const weight = junctionWeight(left.token, right.token);
    if (weight >= HARD_JUNCTION_CONSONANTS)
      out.push({ a: left.index, b: right.index, consonants: weight });
  }
  return out;
}

export function denseWords(tokens: readonly AnalyzedToken[]): number[] {
  const long = tokens.flatMap((token, index) =>
    token.kind === "word" && token.syllables >= DENSE_WORD_SYLLABLES ? [index] : [],
  );
  return long.length >= DENSE_WORD_COUNT ? long : [];
}
