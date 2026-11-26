import { phraseOf, pronounceIn, verdictIn, type EngineContext, type Phrase } from "./context.js";
import { detectLanguage, type TokenLang } from "./langid.js";
import { lookupForm } from "./normalize.js";
import type { Dialect, Pronunciation, Vowel } from "./phones.js";
import { isRhyme, type RhymeKind } from "./score.js";
import { detectScript, type Script } from "./script.js";
import { tokenize, type Token } from "./tokenize.js";
import {
  BAR_TEXT_MAX,
  INTERNAL_OPEN_MIN_CHAIN,
  RHYME_NUCLEUS_FLOOR,
  vowelSimilarity,
} from "./weights.js";

export interface AnalyzedToken extends Token {
  readonly lang: TokenLang;
  readonly dialect?: Dialect;
  readonly confidence: number;
  readonly pron: Pronunciation | null;
  readonly alternatives: readonly Pronunciation[];
  readonly syllables: number;
  readonly stop: boolean;
}

export interface InternalPair {
  readonly a: number;
  readonly b: number;
  readonly kind: RhymeKind;
  readonly score: number;
  readonly chain: number;
  readonly repetition: boolean;
}

export interface BarAnalysis {
  readonly text: string;
  readonly script: Script;
  readonly lighter: boolean;
  readonly tokens: readonly AnalyzedToken[];
  readonly syllables: { readonly count: number; readonly estimated: boolean };
  readonly end: {
    readonly token_index: number;
    readonly text: string;
    readonly key: string;
  } | null;
  readonly radif_candidate: readonly string[];
  readonly internal: readonly InternalPair[];
  readonly has_numbers: boolean;
  readonly flags: readonly "input_truncated"[];
}

export const BUILT_IN_STOPWORDS: ReadonlySet<string> = new Set([
  "ka",
  "ki",
  "ke",
  "ko",
  "se",
  "ne",
  "hai",
  "hain",
  "ho",
  "hoon",
  "tha",
  "thi",
  "the",
  "to",
  "toh",
  "bhi",
  "hi",
  "na",
  "aur",
  "ya",
  "pe",
  "par",
  "mein",
  "me",
  "main",
  "ye",
  "yeh",
  "wo",
  "woh",
  "is",
  "us",
  "a",
  "an",
  "and",
  "or",
  "of",
  "in",
  "on",
  "at",
  "for",
  "with",
  "are",
  "was",
  "i",
  "it",
  "my",
  "you",
  "your",
  "i'm",
  "so",
  "but",
]);

export function isStopword(token: Token, lang: TokenLang, context: EngineContext): boolean {
  const word = lookupForm(token.norm);
  const data = context.data;
  if (data !== null && (data.stopwords.ru.size > 0 || data.stopwords.en.size > 0)) {
    if (lang === "en") return data.stopwords.en.has(token.norm) || data.stopwords.en.has(word);
    return data.stopwords.ru.has(word) || BUILT_IN_STOPWORDS.has(word);
  }
  return BUILT_IN_STOPWORDS.has(word) || BUILT_IN_STOPWORDS.has(token.norm);
}

export function wordIdentity(token: AnalyzedToken): string {
  return token.pron?.headword ?? token.pron?.word ?? token.norm;
}

export function tokenPhrase(token: AnalyzedToken): Phrase | null {
  if (token.pron === null) return null;
  return phraseOf([token.alternatives], wordIdentity(token));
}

/** The token's phrase, built once per analysed token. */
export function tokenPhraseIn(context: EngineContext, token: AnalyzedToken): Phrase | null {
  const known = context.tokenPhrases.get(token);
  if (known !== undefined) return known;
  const phrase = tokenPhrase(token);
  context.tokenPhrases.set(token, phrase);
  return phrase;
}

/** Analyses one bar on its own: tokens with language and sound, syllables, end word, a radif candidate and rhymes inside the bar. */
export function analyzeBarIn(context: EngineContext, rawText: string): BarAnalysis {
  const truncated = rawText.length > BAR_TEXT_MAX;
  const text = truncated ? rawText.slice(0, BAR_TEXT_MAX) : rawText;
  const base = tokenize(text);
  const labels = detectLanguage(base, context.data);
  const tokens: AnalyzedToken[] = base.map((token, index) => {
    const label = labels[index] ?? { lang: "none" as const, confidence: 1 };
    const lang = label.lang;
    const alternatives =
      token.kind === "word" && lang !== "none" ? pronounceIn(context, token.norm, lang) : [];
    const pron = alternatives[0] ?? null;
    const analysed: AnalyzedToken = {
      ...token,
      lang,
      confidence: label.confidence,
      pron,
      alternatives,
      syllables: pron?.syllables.length ?? 0,
      stop: token.kind === "word" && isStopword(token, lang, context),
    };
    return label.dialect === undefined ? analysed : { ...analysed, dialect: label.dialect };
  });
  const words = tokens
    .map((token, index) => ({ token, index }))
    .filter(({ token }) => token.kind === "word" && token.pron !== null);
  const count = words.reduce((sum, { token }) => sum + token.syllables, 0);
  const estimated = words.some(({ token }) => token.pron?.estimated === true);
  const script = detectScript(text);
  const lighter = script === "urdu";
  const last = words.at(-1);
  const end =
    last === undefined
      ? null
      : { token_index: last.index, text: last.token.text, key: last.token.pron?.key ?? "" };
  const radif = words.slice(-3).map(({ token }) => wordIdentity(token));
  const internal = lighter ? [] : internalPairs(context, tokens);
  return {
    text,
    script,
    lighter,
    tokens,
    syllables: { count, estimated },
    end,
    radif_candidate: radif,
    internal,
    has_numbers: tokens.some((token) => token.kind === "number"),
    flags: truncated ? ["input_truncated"] : [],
  };
}

function eligible(tokens: readonly AnalyzedToken[]): number[] {
  const wordIndexes = tokens.flatMap((token, index) =>
    token.kind === "word" && token.pron !== null && token.lang !== "ur" ? [index] : [],
  );
  const lastWord = wordIndexes.at(-1);
  return wordIndexes.filter((index) => index === lastWord || tokens[index]?.stop !== true);
}

/** Rhymes and repetitions between words of one bar; function words count only when they end the bar (FR-LYR-09). */
export function internalPairs(
  context: EngineContext,
  tokens: readonly AnalyzedToken[],
): InternalPair[] {
  const indexes = eligible(tokens);
  const pairs: InternalPair[] = [];
  for (let i = 0; i < indexes.length; i++) {
    for (let j = i + 1; j < indexes.length; j++) {
      const a = indexes[i];
      const b = indexes[j];
      if (a === undefined || b === undefined) continue;
      const pair = pairBetween(context, tokens[a], tokens[b]);
      if (pair !== null) pairs.push({ a, b, ...pair });
    }
  }
  return pairs;
}

export function pairBetween(
  context: EngineContext,
  left: AnalyzedToken | undefined,
  right: AnalyzedToken | undefined,
): Omit<InternalPair, "a" | "b"> | null {
  if (left === undefined || right === undefined) return null;
  const a = tokenPhraseIn(context, left);
  const b = tokenPhraseIn(context, right);
  if (a === null || b === null) return null;
  if (a.sides[0]?.identity !== b.sides[0]?.identity && !mayRhyme(a, b)) return null;
  const result = verdictIn(context, a, b);
  if (result.kind === "identical") {
    return { kind: "identical", score: result.score, chain: result.chain, repetition: true };
  }
  if (!isRhyme(result)) return null;
  if (result.chain < INTERNAL_OPEN_MIN_CHAIN && openMultisyllable(a) && openMultisyllable(b))
    return null;
  return { kind: result.kind, score: result.score, chain: result.chain, repetition: false };
}

const DIPHTHONGS: ReadonlySet<Vowel> = new Set(["AY", "AW", "OY"]);

/** False only when no reading's final vowels are close enough for slant or assonance, so the pair can be skipped unscored; a diphthong may be matched by a merged hiatus, so it is always scored. */
function mayRhyme(a: Phrase, b: Phrase): boolean {
  for (const left of a.sides) {
    const x = left.syllables.at(-1)?.nucleus;
    if (x === undefined || DIPHTHONGS.has(x)) return true;
    for (const right of b.sides) {
      const y = right.syllables.at(-1)?.nucleus;
      if (y === undefined || DIPHTHONGS.has(y)) return true;
      if (vowelSimilarity(x, y) >= RHYME_NUCLEUS_FLOOR) return true;
    }
  }
  return false;
}

/** A word of two or more syllables ending on an open syllable (`mera`, `bana`): such endings are too common in Urdu to mark alone. One-syllable words (`fly`, `high`, `sky`) are exempt. */
function openMultisyllable(phrase: Phrase): boolean {
  return phrase.sides.every((side) => {
    const last = side.syllables.at(-1);
    if (last === undefined || side.syllables.length < 2) return false;
    return last.coda.length === 0 && !last.nasal;
  });
}
