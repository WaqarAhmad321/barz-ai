import type { Consonant, Lang, Pronunciation, Syllable, Vowel } from "./phones.js";
import {
  ASSONANCE_NUCLEUS_THRESHOLD,
  CHAIN_CODA_WEIGHT,
  CHAIN_LINK_THRESHOLD,
  CHAIN_MAX,
  CHAIN_NUCLEUS_WEIGHT,
  CODA_BOTH_OPEN,
  CODA_NASAL_VS_N,
  CODA_OPEN_VS_CLOSED,
  CODA_OPEN_VS_H,
  CODA_UNMATCHED_FACTOR,
  DIPHTHONG_FROM_HIATUS,
  FINAL_CODA_WEIGHT,
  FINAL_NUCLEUS_WEIGHT,
  MULTI_CHAIN_WEIGHT,
  MULTI_FINAL_WEIGHT,
  NASAL_MISMATCH,
  PERFECT_THRESHOLD,
  SLANT_THRESHOLD,
  SUFFIX_PRECEDING_DIFFERENT,
  SUFFIX_SYLLABLES,
  WEAK_THRESHOLD,
  consonantSimilarity,
  vowelSimilarity,
} from "./weights.js";
import { keyOf } from "./phones.js";
import { readableSyllables, readableTail } from "./readable.js";

export type RhymeKind = "identical" | "perfect" | "slant" | "assonance" | "weak" | "none";
export type RhymeFlag = "suffix_only" | "unstressed_only" | "diphthong" | "estimated";

export interface RhymeScore {
  readonly score: number;
  readonly kind: RhymeKind;
  readonly chain: number;
  readonly final: number;
  readonly flags: readonly RhymeFlag[];
  readonly explain: string;
}

export interface SoundSide {
  readonly syllables: readonly Syllable[];
  readonly lang: Lang;
  readonly identity: string;
  readonly estimated: boolean;
}

export const KIND_RANK: Readonly<Record<RhymeKind, number>> = {
  perfect: 5,
  slant: 4,
  assonance: 3,
  weak: 2,
  none: 1,
  identical: 0,
};

const ROUND = 1000;

function round(value: number): number {
  return Math.round(value * ROUND) / ROUND;
}

/** Perfect and slant always count; assonance counts only inside a chain of two or more syllables (§7.3 step 6). */
export function isRhyme(result: Pick<RhymeScore, "kind" | "chain">): boolean {
  if (result.kind === "perfect" || result.kind === "slant") return true;
  return result.kind === "assonance" && result.chain >= 2;
}

function codaSimilarity(a: Syllable, b: Syllable): number {
  const ca = a.coda;
  const cb = b.coda;
  if (ca.length === 0 && cb.length === 0) return CODA_BOTH_OPEN;
  if (ca.length === 0 || cb.length === 0) {
    const closed = ca.length === 0 ? cb : ca;
    const open = ca.length === 0 ? a : b;
    if (closed.length === 1 && closed[0] === "H") return CODA_OPEN_VS_H;
    if (open.nasal && closed.length === 1 && (closed[0] === "N" || closed[0] === "NG"))
      return CODA_NASAL_VS_N;
    return CODA_OPEN_VS_CLOSED;
  }
  const pairs = Math.min(ca.length, cb.length);
  let total = 0;
  for (let offset = 1; offset <= pairs; offset++) {
    const left = ca[ca.length - offset];
    const right = cb[cb.length - offset];
    if (left === undefined || right === undefined) continue;
    total += consonantSimilarity(left, right);
  }
  const unmatched = Math.abs(ca.length - cb.length);
  return (total / pairs) * CODA_UNMATCHED_FACTOR ** unmatched;
}

function nasalVsCoda(a: Syllable, b: Syllable): boolean {
  const isN = (coda: readonly Consonant[]): boolean =>
    coda.length === 1 && (coda[0] === "N" || coda[0] === "NG");
  return (
    (a.nasal && a.coda.length === 0 && !b.nasal && isN(b.coda)) ||
    (b.nasal && b.coda.length === 0 && !a.nasal && isN(a.coda))
  );
}

function nucleusSimilarity(a: Syllable, b: Syllable): number {
  const base = vowelSimilarity(a.nucleus, b.nucleus);
  if (a.nasal === b.nasal || nasalVsCoda(a, b)) return base;
  return base * NASAL_MISMATCH;
}

interface Merged {
  readonly syllables: readonly Syllable[];
  readonly factor: number;
}

const HIATUS_DIPHTHONGS: readonly (readonly [Vowel, Vowel, "AY" | "AW" | "OY"])[] = [
  ["AA", "II", "AY"],
  ["AA", "O", "AW"],
  ["O", "II", "OY"],
];

/** R12: a word-final hiatus `aa.ii`, `aa.o`, `o.ii` is scored as the English diphthong it sounds like, applied only against a diphthong. */
function mergeHiatus(side: readonly Syllable[], target: Vowel): Merged | null {
  if (target !== "AY" && target !== "AW" && target !== "OY") return null;
  const last = side.at(-1);
  const before = side.at(-2);
  if (last === undefined || before === undefined) return null;
  if (last.onset.length > 0 || before.coda.length > 0) return null;
  const match = HIATUS_DIPHTHONGS.find(
    ([first, second, diphthong]) =>
      first === before.nucleus && second === last.nucleus && diphthong === target,
  );
  if (match === undefined) return null;
  const merged: Syllable = {
    onset: before.onset,
    nucleus: target,
    coda: last.coda,
    stress: before.stress,
    nasal: last.nasal || before.nasal,
  };
  return { syllables: [...side.slice(0, -2), merged], factor: DIPHTHONG_FROM_HIATUS[target] };
}

function lastStressDistance(syllables: readonly Syllable[]): number {
  for (let index = syllables.length - 1; index >= 0; index--) {
    if (syllables[index]?.stress === 1) return syllables.length - index;
  }
  return 1;
}

function syllableKey(syllable: Syllable): string {
  return keyOf([{ ...syllable, stress: 0 }]);
}

interface Comparison {
  readonly score: number;
  readonly final: number;
  readonly nucleus: number;
  readonly chain: number;
  readonly preceding: number;
  readonly codaSame: boolean;
  readonly flags: RhymeFlag[];
  readonly a: readonly Syllable[];
  readonly b: readonly Syllable[];
}

function compareSyllables(
  aIn: readonly Syllable[],
  bIn: readonly Syllable[],
  langA: Lang,
  langB: Lang,
): Comparison | null {
  let a = aIn;
  let b = bIn;
  let factor = 1;
  const flags: RhymeFlag[] = [];
  const lastA = a.at(-1);
  const lastB = b.at(-1);
  if (lastA === undefined || lastB === undefined) return null;
  const mergedA = mergeHiatus(a, lastB.nucleus);
  const mergedB = mergedA === null ? mergeHiatus(b, lastA.nucleus) : null;
  if (mergedA !== null) {
    a = mergedA.syllables;
    factor = mergedA.factor;
    flags.push("diphthong");
  } else if (mergedB !== null) {
    b = mergedB.syllables;
    factor = mergedB.factor;
    flags.push("diphthong");
  }
  const finalA = a.at(-1);
  const finalB = b.at(-1);
  if (finalA === undefined || finalB === undefined) return null;
  const nucleus =
    nucleusSimilarity(finalA, finalB) *
    (factor < 1 && finalA.nucleus === finalB.nucleus ? factor : 1);
  const coda = nasalVsCoda(finalA, finalB) ? CODA_NASAL_VS_N : codaSimilarity(finalA, finalB);
  const codaSame = nasalVsCoda(finalA, finalB) || finalA.coda.join() === finalB.coda.join();
  const final = FINAL_NUCLEUS_WEIGHT * nucleus + FINAL_CODA_WEIGHT * coda;
  const sims = [final];
  let preceding = 0;
  let chain = 1;
  const span = Math.min(a.length, b.length, CHAIN_MAX);
  for (let offset = 2; offset <= Math.min(a.length, b.length); offset++) {
    const sa = a[a.length - offset];
    const sb = b[b.length - offset];
    if (sa === undefined || sb === undefined) break;
    const similarity =
      CHAIN_NUCLEUS_WEIGHT * nucleusSimilarity(sa, sb) + CHAIN_CODA_WEIGHT * codaSimilarity(sa, sb);
    if (offset === 2) preceding = similarity;
    if (similarity < CHAIN_LINK_THRESHOLD || offset > span) break;
    sims.push(similarity);
    chain = offset;
  }
  const score =
    chain === 1
      ? final
      : MULTI_FINAL_WEIGHT * final +
        MULTI_CHAIN_WEIGHT * (sims.reduce((sum, value) => sum + value, 0) / sims.length);
  const anchorMissed =
    (langA === "en" && lastStressDistance(a) > chain) ||
    (langB === "en" && lastStressDistance(b) > chain);
  if (anchorMissed) flags.push("unstressed_only");
  return { score, final, nucleus, chain, preceding, codaSame, flags, a, b };
}

function kindOf(comparison: Comparison): { kind: RhymeKind; flags: RhymeFlag[] } {
  const flags = [...comparison.flags];
  let kind: RhymeKind;
  if (comparison.final >= PERFECT_THRESHOLD && comparison.codaSame) kind = "perfect";
  else if (comparison.final >= SLANT_THRESHOLD) kind = "slant";
  else if (comparison.nucleus >= ASSONANCE_NUCLEUS_THRESHOLD) kind = "assonance";
  else if (comparison.final >= WEAK_THRESHOLD) kind = "weak";
  else kind = "none";
  const finalA = comparison.a.at(-1);
  const finalB = comparison.b.at(-1);
  const suffixOnly =
    kind !== "none" &&
    kind !== "weak" &&
    comparison.chain === 1 &&
    comparison.a.length >= 2 &&
    comparison.b.length >= 2 &&
    finalA !== undefined &&
    finalB !== undefined &&
    SUFFIX_SYLLABLES.has(syllableKey(finalA)) &&
    SUFFIX_SYLLABLES.has(syllableKey(finalB)) &&
    comparison.preceding < SUFFIX_PRECEDING_DIFFERENT;
  if (suffixOnly) {
    flags.push("suffix_only");
    kind = "weak";
  }
  if (flags.includes("unstressed_only") && KIND_RANK[kind] > KIND_RANK.weak) kind = "weak";
  return { kind, flags };
}

function explainFor(kind: RhymeKind, comparison: Comparison, flags: readonly RhymeFlag[]): string {
  const tail = readableTail(comparison.a, comparison.chain);
  if (kind === "identical") return "same word: repetition, not a rhyme";
  if (flags.includes("suffix_only"))
    return `only the ending -${readableSyllables(comparison.a.slice(-1))} matches`;
  if (flags.includes("unstressed_only")) return `only the unstressed ending -${tail} matches`;
  if (kind === "none") return "the end sounds differ";
  if (comparison.chain >= 2) return `${comparison.chain}-syllable chain on -${tail}`;
  if (kind === "perfect") return `matches -${tail}`;
  if (kind === "slant") return `close to -${tail}`;
  if (kind === "assonance") return `same vowel as -${tail}`;
  return `faint match on -${tail}`;
}

/** Scores two pronounced sides (§7.3); every alternative pair is tried and the strongest wins. */
export interface RankedPair {
  readonly result: Omit<RhymeScore, "explain">;
  readonly comparison: Comparison;
}

/** The strongest reading of every alternative pair, without its explanation; the finder ranks thousands of these. */
export function rankSides(
  left: readonly SoundSide[],
  right: readonly SoundSide[],
): RankedPair | null {
  let best: RankedPair | null = null;
  for (const a of left) {
    for (const b of right) {
      const comparison = compareSyllables(a.syllables, b.syllables, a.lang, b.lang);
      if (comparison === null) continue;
      const identical = a.identity === b.identity;
      const decided = identical
        ? { kind: "identical" as const, flags: comparison.flags }
        : kindOf(comparison);
      const flags =
        a.estimated || b.estimated ? [...decided.flags, "estimated" as const] : decided.flags;
      const result = {
        score: round(comparison.score),
        kind: decided.kind,
        chain: comparison.chain,
        final: round(comparison.final),
        flags,
      };
      if (best === null || better(result, best.result)) best = { result, comparison };
    }
  }
  return best;
}

export function explainRanked(ranked: RankedPair): string {
  return explainFor(ranked.result.kind, ranked.comparison, ranked.result.flags);
}

export type RhymeVerdict = Omit<RhymeScore, "explain">;

const NO_VERDICT: RhymeVerdict = { score: 0, kind: "none", chain: 0, final: 0, flags: [] };

/** The strongest reading of two pronounced sides without its explanation, for the analysis passes that only need kind, score and chain. */
export function verdictOf(left: readonly SoundSide[], right: readonly SoundSide[]): RhymeVerdict {
  return rankSides(left, right)?.result ?? NO_VERDICT;
}

/** Scores two pronounced sides (§7.3); every alternative pair is tried and the strongest wins. */
export function scoreSides(left: readonly SoundSide[], right: readonly SoundSide[]): RhymeScore {
  const ranked = rankSides(left, right);
  if (ranked === null)
    return { score: 0, kind: "none", chain: 0, final: 0, flags: [], explain: "nothing to compare" };
  return { ...ranked.result, explain: explainRanked(ranked) };
}

function better(
  candidate: Omit<RhymeScore, "explain">,
  current: Omit<RhymeScore, "explain">,
): boolean {
  if (candidate.kind === "identical" || current.kind === "identical") {
    return candidate.kind === "identical" && current.kind !== "identical";
  }
  const rank = KIND_RANK[candidate.kind] - KIND_RANK[current.kind];
  if (rank !== 0) return rank > 0;
  if (candidate.chain !== current.chain) return candidate.chain > current.chain;
  return candidate.score > current.score;
}

export function sideOf(prons: readonly Pronunciation[]): SoundSide[] {
  return prons.map((pron) => ({
    syllables: pron.syllables,
    lang: pron.lang,
    identity: pron.headword ?? pron.word,
    estimated: pron.estimated,
  }));
}
