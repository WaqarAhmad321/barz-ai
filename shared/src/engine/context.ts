import type { EngineData } from "./data.js";
import { detectLanguage } from "./langid.js";
import type { Lang, Pronunciation, Syllable } from "./phones.js";
import { pronounce } from "./pronounce.js";
import {
  scoreSides,
  sideOf,
  verdictOf,
  type RhymeScore,
  type RhymeVerdict,
  type SoundSide,
} from "./score.js";
import { tokenize } from "./tokenize.js";

/** Memo tables for one engine instance or one analysis cache; they never change an answer, only skip recomputing it. Phrases are interned to small numbers so a pair score is found by a number, not by joining two long sound keys. */
export interface EngineContext {
  readonly data: EngineData | null;
  readonly prons: Map<string, readonly Pronunciation[]>;
  readonly scores: Map<number, RhymeVerdict>;
  /** Every distinct verdict once: most pairs share a handful of outcomes, so the score memo holds references, not copies. */
  readonly verdicts: Map<string, RhymeVerdict>;
  readonly phraseIds: Map<string, number>;
  readonly phraseIdOf: WeakMap<Phrase, { readonly generation: number; readonly id: number }>;
  readonly tokenPhrases: WeakMap<object, Phrase | null>;
  /** Bumped whenever the phrase ids are reset, so an id remembered on an older phrase is never reused. */
  readonly interning: { generation: number };
  readonly phraseIdLimit: number;
}

const MEMO_LIMIT = 50_000;
/** Phrase ids stay below this, so two of them pack into one exact number key. */
const PHRASE_ID_SPACE = 2 ** 26;
const PHRASE_ID_LIMIT = MEMO_LIMIT * 4;

export function makeContext(
  data: EngineData | null | undefined,
  phraseIdLimit = PHRASE_ID_LIMIT,
): EngineContext {
  return {
    data: data ?? null,
    prons: new Map(),
    scores: new Map(),
    verdicts: new Map(),
    phraseIds: new Map(),
    phraseIdOf: new WeakMap(),
    tokenPhrases: new WeakMap(),
    interning: { generation: 0 },
    phraseIdLimit,
  };
}

function remember<K, V>(map: Map<K, V>, key: K, value: V): V {
  if (map.size >= MEMO_LIMIT) map.clear();
  map.set(key, value);
  return value;
}

export function pronounceIn(
  context: EngineContext,
  word: string,
  lang?: Lang,
): readonly Pronunciation[] {
  const key = `${lang ?? "?"}|${word}`;
  const known = context.prons.get(key);
  if (known !== undefined) return known;
  return remember(context.prons, key, pronounce(word, lang, context.data));
}

export interface Phrase {
  readonly sides: readonly SoundSide[];
  readonly key: string;
  readonly words: readonly string[];
}

/** A phrase's sound: its words' best pronunciations joined, with up to two alternatives for the last word. */
export function phraseOf(parts: readonly (readonly Pronunciation[])[], identity: string): Phrase {
  const fixed: Syllable[] = [];
  for (const prons of parts.slice(0, -1)) fixed.push(...(prons[0]?.syllables ?? []));
  const last = parts.at(-1) ?? [];
  const sides: SoundSide[] = sideOf(last).map((side) => ({
    ...side,
    syllables: [...fixed, ...side.syllables],
    identity,
  }));
  const key = sides
    .map((side) => `${side.lang}:${side.syllables.map(syllableCode).join(".")}`)
    .join("/");
  return { sides, key: `${identity}=${key}`, words: parts.map((prons) => prons[0]?.word ?? "") };
}

function syllableCode(syllable: Syllable): string {
  return `${syllable.onset.join("")}${syllable.stress === 1 ? "'" : ""}${syllable.nucleus}${syllable.nasal ? "~" : ""}${syllable.coda.join("")}`;
}

export function phraseFromText(context: EngineContext, text: string): Phrase | null {
  const tokens = tokenize(text);
  const labels = detectLanguage(tokens, context.data);
  const parts: (readonly Pronunciation[])[] = [];
  const identities: string[] = [];
  tokens.forEach((token, index) => {
    if (token.kind !== "word") return;
    const label = labels[index];
    const lang = label === undefined || label.lang === "none" ? undefined : label.lang;
    const prons = pronounceIn(context, token.norm, lang);
    if (prons.length === 0) return;
    parts.push(prons);
    identities.push(prons[0]?.headword ?? prons[0]?.word ?? token.norm);
  });
  if (parts.length === 0) return null;
  return phraseOf(parts, identities.join(" "));
}

function phraseId(context: EngineContext, phrase: Phrase): number {
  const known = context.phraseIdOf.get(phrase);
  if (known?.generation === context.interning.generation) return known.id;
  let id = context.phraseIds.get(phrase.key);
  if (id === undefined) {
    if (context.phraseIds.size >= context.phraseIdLimit) {
      context.phraseIds.clear();
      context.scores.clear();
      context.interning.generation++;
    }
    id = context.phraseIds.size;
    context.phraseIds.set(phrase.key, id);
  }
  context.phraseIdOf.set(phrase, { generation: context.interning.generation, id });
  return id;
}

/** Kind, score and chain of two phrases, memoised by their interned ids. */
export function verdictIn(context: EngineContext, a: Phrase, b: Phrase): RhymeVerdict {
  const [first, second] = a.key <= b.key ? [a, b] : [b, a];
  const generation = context.interning.generation;
  const firstId = phraseId(context, first);
  const secondId = phraseId(context, second);
  const settledFirstId =
    context.interning.generation === generation ? firstId : phraseId(context, first);
  const key = settledFirstId * PHRASE_ID_SPACE + secondId;
  const known = context.scores.get(key);
  if (known !== undefined) return known;
  return remember(
    context.scores,
    key,
    sharedVerdict(context, verdictOf(first.sides, second.sides)),
  );
}

function sharedVerdict(context: EngineContext, verdict: RhymeVerdict): RhymeVerdict {
  const key = `${verdict.kind}|${String(verdict.score)}|${String(verdict.final)}|${String(verdict.chain)}|${verdict.flags.join(",")}`;
  const known = context.verdicts.get(key);
  if (known !== undefined) return known;
  return remember(context.verdicts, key, verdict);
}

/** The full score with its plain-words explanation, for `scoreRhyme`. */
export function scoreIn(a: Phrase, b: Phrase): RhymeScore {
  const [first, second] = a.key <= b.key ? [a, b] : [b, a];
  return scoreSides(first.sides, second.sides);
}
