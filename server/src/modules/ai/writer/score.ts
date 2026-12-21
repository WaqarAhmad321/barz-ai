import type { Engine, RhymeKind } from "@barz/shared/engine";

export type WriterTool = "verse" | "hook" | "chorus";

export interface BarParts {
  readonly rhyme: number;
  readonly internal: number;
  readonly syllables: number;
  readonly repetition: number;
  readonly prose: number;
}

export interface BarScore {
  readonly bar: number;
  readonly total: number;
  readonly parts: BarParts;
  readonly syllable_count: number;
  readonly fillers: readonly string[];
}

type Weights = Readonly<Record<keyof BarParts, number>>;

// A hook or chorus repeats on purpose, so repetition carries no weight there.
const WEIGHTS: Readonly<Record<WriterTool, Weights>> = {
  verse: { rhyme: 0.35, internal: 0.2, syllables: 0.15, repetition: 0.1, prose: 0.2 },
  hook: { rhyme: 0.4, internal: 0.1, syllables: 0.2, repetition: 0, prose: 0.3 },
  chorus: { rhyme: 0.4, internal: 0.1, syllables: 0.2, repetition: 0, prose: 0.3 },
};

const RHYME_VALUE: Readonly<Record<RhymeKind, number>> = {
  perfect: 1,
  slant: 0.85,
  assonance: 0.4,
  weak: 0.2,
  none: 0,
  identical: 0,
};
const MULTI_ASSONANCE_VALUE = 0.7;
// A bar's end may answer a partner up to two bars away (AABB, ABAB and ABBA all count).
const PARTNER_REACH = 2;
export const RHYME_PASS = 0.7;
const INTERNAL_FULL = 3;
const FILLER_PENALTY = 0.35;
const REPEAT_PENALTY = 0.34;
const MIN_CONTENT_WORD = 3;

// QB-00's narration markers: a bar leaning on these reads like prose broken into lines.
export const FILLER_PHRASES: readonly string[] = [
  "aur phir",
  "keh rahi thi",
  "keh raha tha",
  "and then",
  "so then",
  "tha",
  "thi",
  "theen",
  "thay",
  "phir",
  "kaha",
];

const SHORT_WORDS: ReadonlySet<string> = new Set([
  "the",
  "and",
  "hai",
  "hain",
  "main",
  "mein",
  "tum",
  "you",
  "yeh",
  "woh",
  "nahi",
  "kya",
  "but",
  "for",
  "with",
]);

function words(text: string): string[] {
  return text
    .toLowerCase()
    .replace(/[^\p{L}\p{N}\s']/gu, " ")
    .split(/\s+/u)
    .filter((word) => word !== "");
}

function endWords(text: string): string[] {
  return words(text).slice(-2);
}

export function fillersIn(text: string): string[] {
  const padded = ` ${words(text).join(" ")} `;
  const found: string[] = [];
  let rest = padded;
  for (const phrase of FILLER_PHRASES) {
    const needle = ` ${phrase} `;
    while (rest.includes(needle)) {
      found.push(phrase);
      rest = rest.replace(needle, " ");
    }
  }
  return found;
}

function repeatedContentWords(text: string): number {
  const seen = new Set<string>();
  let repeats = 0;
  for (const word of words(text)) {
    if (word.length < MIN_CONTENT_WORD || SHORT_WORDS.has(word)) {
      continue;
    }
    if (seen.has(word)) {
      repeats += 1;
    }
    seen.add(word);
  }
  return repeats;
}

function rhymeValue(kind: RhymeKind, chain: number): number {
  if (kind === "assonance" && chain >= 2) {
    return MULTI_ASSONANCE_VALUE;
  }
  return RHYME_VALUE[kind];
}

// A shared last word is a radif (a held refrain word): the rhyme then sits on the word before it.
function pairRhyme(engine: Engine, own: readonly string[], partner: readonly string[]): number {
  const ownLast = own.at(-1);
  const partnerLast = partner.at(-1);
  if (ownLast === undefined || partnerLast === undefined) {
    return 0;
  }
  if (ownLast !== partnerLast) {
    const score = engine.scoreRhyme(ownLast, partnerLast);
    return rhymeValue(score.kind, score.chain);
  }
  const ownBefore = own.at(-2);
  const partnerBefore = partner.at(-2);
  if (ownBefore === undefined || partnerBefore === undefined || ownBefore === partnerBefore) {
    return 0;
  }
  const score = engine.scoreRhyme(ownBefore, partnerBefore);
  return rhymeValue(score.kind, score.chain);
}

function endRhyme(engine: Engine, ends: readonly (readonly string[])[], index: number): number {
  const own = ends[index] ?? [];
  let best = 0;
  for (let other = index - PARTNER_REACH; other <= index + PARTNER_REACH; other += 1) {
    const partner = ends[other];
    if (other === index || partner === undefined) {
      continue;
    }
    best = Math.max(best, pairRhyme(engine, own, partner));
  }
  return best;
}

function internalRhyme(engine: Engine, text: string): number {
  const bar = engine.analyzeBar(text);
  const counted = bar.internal.filter(
    (pair) => !pair.repetition && rhymeValue(pair.kind, pair.chain) >= RHYME_PASS,
  );
  const multi = counted.filter((pair) => pair.chain >= 2).length;
  return Math.min(1, (counted.length + multi) / INTERNAL_FULL);
}

export function syllableFit(count: number, target: number | null): number {
  if (target === null || target <= 0) {
    return 1;
  }
  return Math.max(0, 1 - Math.abs(count - target) / target);
}

function round(value: number): number {
  return Math.round(value * 1000) / 1000;
}

// Engine score per bar (FR-AI-27 judge, part a): pure, so the same lines always score the same.
export function scoreLines(
  engine: Engine,
  tool: WriterTool,
  lines: readonly string[],
  syllableTarget: number | null,
): BarScore[] {
  const weights = WEIGHTS[tool];
  const ends = lines.map(endWords);
  return lines.map((text, index) => {
    const count = engine.syllables(text).count;
    const fillers = fillersIn(text);
    const parts: BarParts = {
      rhyme: endRhyme(engine, ends, index),
      internal: internalRhyme(engine, text),
      syllables: syllableFit(count, syllableTarget),
      repetition: Math.max(0, 1 - REPEAT_PENALTY * repeatedContentWords(text)),
      prose: Math.max(0, 1 - FILLER_PENALTY * fillers.length),
    };
    const total =
      parts.rhyme * weights.rhyme +
      parts.internal * weights.internal +
      parts.syllables * weights.syllables +
      parts.repetition * weights.repetition +
      parts.prose * weights.prose;
    return { bar: index + 1, total: round(total), parts, syllable_count: count, fillers };
  });
}

// A draft with too few or too many bars loses the share it is off by.
export function draftEngineScore(scores: readonly BarScore[], barCount: number): number {
  if (scores.length === 0) {
    return 0;
  }
  const mean = scores.reduce((sum, score) => sum + score.total, 0) / scores.length;
  const countFit = Math.min(scores.length, barCount) / Math.max(scores.length, barCount);
  return round(mean * countFit);
}

export const ENGINE_SHARE = 0.5;

export function combinedScore(engine: number, judge: number | null): number {
  return judge === null ? engine : round(engine * ENGINE_SHARE + judge * (1 - ENGINE_SHARE));
}

export interface Ranked {
  readonly index: number;
  readonly total: number;
  readonly engine: number;
}

// Best first; a tie goes to the higher engine score, then to the earlier draft.
export function rankDrafts(drafts: readonly Ranked[]): Ranked[] {
  return [...drafts].sort((a, b) => b.total - a.total || b.engine - a.engine || a.index - b.index);
}

const REWRITE_MIN = 2;
const REWRITE_MAX = 4;
const REWRITE_BELOW = 0.75;

// The weakest bars (combined engine and judge), at most four, only those below the bar.
export function weakestBars(
  bars: readonly { bar: number; engine: number; judge: number | null }[],
): number[] {
  const scored = bars
    .map((bar) => ({ bar: bar.bar, score: combinedScore(bar.engine, bar.judge) }))
    .sort((a, b) => a.score - b.score || a.bar - b.bar);
  const below = scored.filter((bar) => bar.score < REWRITE_BELOW);
  if (below.length === 0) {
    return [];
  }
  const count = Math.min(REWRITE_MAX, Math.max(REWRITE_MIN, below.length));
  return scored
    .slice(0, count)
    .map((bar) => bar.bar)
    .sort((a, b) => a - b);
}

// A rewrite is kept only when its bar scores higher and no bar's end rhyme falls below the pass.
export function acceptRewrite(
  engine: Engine,
  tool: WriterTool,
  lines: readonly string[],
  barIndex: number,
  replacement: string,
  syllableTarget: number | null,
): boolean {
  const before = scoreLines(engine, tool, lines, syllableTarget);
  const next = lines.map((line, index) => (index === barIndex ? replacement : line));
  const after = scoreLines(engine, tool, next, syllableTarget);
  const oldBar = before[barIndex];
  const newBar = after[barIndex];
  if (oldBar === undefined || newBar === undefined) {
    return false;
  }
  if (newBar.total <= oldBar.total || newBar.parts.rhyme < RHYME_PASS) {
    return false;
  }
  return after.every(
    (score, index) =>
      score.parts.rhyme >= RHYME_PASS || score.parts.rhyme >= (before[index]?.parts.rhyme ?? 0),
  );
}

const COMFORT_SYLLABLES_PER_SECOND = 4.5;
const SECONDS_PER_BAR_AT_ONE_BPM = 240;
const SYLLABLES_MIN = 8;
const SYLLABLES_MAX = 16;
const DEFAULT_SYLLABLES = 12;
const REFRAIN_FEWER = 2;

// Each bar's target: the artist's own median when there are bars, else what the BPM holds.
export function syllableTarget(
  tool: WriterTool,
  bpm: number | null,
  draftMedian: number | null,
): number {
  const base =
    draftMedian !== null && draftMedian > 0
      ? Math.round(draftMedian)
      : bpm === null || bpm <= 0
        ? DEFAULT_SYLLABLES
        : Math.round((COMFORT_SYLLABLES_PER_SECOND * SECONDS_PER_BAR_AT_ONE_BPM) / bpm);
  const clamped = Math.min(SYLLABLES_MAX, Math.max(SYLLABLES_MIN, base));
  return tool === "verse"
    ? clamped
    : Math.max(SYLLABLES_MIN - REFRAIN_FEWER, clamped - REFRAIN_FEWER);
}
