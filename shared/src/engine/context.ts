import type { EngineData } from "./data.js";
import { detectLanguage } from "./langid.js";
import type { Lang, Pronunciation, Syllable } from "./phones.js";
import { pronounce } from "./pronounce.js";
import { scoreSides, sideOf, type RhymeScore, type SoundSide } from "./score.js";
import { tokenize } from "./tokenize.js";

/** Memo tables for one engine instance or one analysis cache; they never change an answer, only skip recomputing it. */
export interface EngineContext {
  readonly data: EngineData | null;
  readonly prons: Map<string, readonly Pronunciation[]>;
  readonly scores: Map<string, RhymeScore>;
}

const MEMO_LIMIT = 50_000;

export function makeContext(data: EngineData | null | undefined): EngineContext {
  return { data: data ?? null, prons: new Map(), scores: new Map() };
}

function remember<V>(map: Map<string, V>, key: string, value: V): V {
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

export function scoreIn(context: EngineContext, a: Phrase, b: Phrase): RhymeScore {
  const [first, second] = a.key <= b.key ? [a, b] : [b, a];
  const key = `${first.key}|${second.key}`;
  const known = context.scores.get(key);
  if (known !== undefined) return known;
  return remember(context.scores, key, scoreSides(first.sides, second.sides));
}
