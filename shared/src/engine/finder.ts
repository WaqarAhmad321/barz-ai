import { makeContext, phraseFromText, type EngineContext } from "./context.js";
import type { EngineData } from "./data.js";
import { vowelClassOf } from "./families.js";
import type { Dialect, Syllable } from "./phones.js";
import { readableTail } from "./readable.js";
import type { IndexedWord } from "./rhyme-index.js";
import { KIND_RANK, isRhyme, scoreSides, type RhymeKind } from "./score.js";
import { tokenize } from "./tokenize.js";
import { FINDER_QUERY_MAX, FINDER_RESULT_LIMIT } from "./weights.js";

export type FinderFilter = "all" | "perfect" | "slant" | "multi";
export type FinderLanguage = "ru" | "en";
export type FinderSyllables = "any" | 1 | 2 | 3 | "4+";

export interface FinderOptions {
  readonly filter?: FinderFilter;
  readonly languages?: readonly FinderLanguage[];
  readonly syllables?: FinderSyllables;
  readonly limit?: number;
}

export interface RhymeCandidate {
  readonly text: string;
  readonly lang: FinderLanguage;
  readonly dialect?: Dialect;
  readonly score: number;
  readonly kind: RhymeKind;
  readonly chain: number;
  readonly syllables: number;
  readonly rank: number;
  readonly reason: string;
}

export type FinderReason = "too_long" | "no_word" | "no_data" | null;

export interface FinderResult {
  readonly query: string;
  readonly key: string;
  readonly candidates: readonly RhymeCandidate[];
  readonly reason: FinderReason;
}

const NEIGHBOUR_VOWEL_CLASSES: Readonly<Record<string, readonly string[]>> = {
  aa: ["aa", "oo", "ow"],
  o: ["o", "ow"],
  ee: ["ee", "ay", "oy"],
  e: ["e"],
  oo: ["oo", "aa"],
  ay: ["ay", "ee"],
  ow: ["ow", "o", "aa"],
  oy: ["oy", "ee"],
};
const CODA_NEIGHBOURS: Readonly<Record<string, readonly string[]>> = {
  "": ["", "n", "r", "l", "m", "k", "t", "s", "p", "f", "ch", "y"],
  r: ["r", "", "l"],
  n: ["n", "", "m"],
  m: ["m", "n", ""],
  t: ["t", "k", "p", ""],
  k: ["k", "t", "p", ""],
  p: ["p", "t", "k", "f", ""],
  l: ["l", "r", ""],
  s: ["s", "ch", ""],
  f: ["f", "p", ""],
  ch: ["ch", "s", ""],
  y: ["y", ""],
};
const NEIGHBOUR_BUCKET_CAP = 400;
const CONFUSABLE_ONSETS: ReadonlySet<string> = new Set([
  "Z|JH",
  "JH|Z",
  "Z|ZH",
  "ZH|Z",
  "K|X",
  "X|K",
  "G|GH",
  "GH|G",
  "P|F",
  "F|P",
  "V|B",
  "B|V",
  "S|SH",
  "SH|S",
]);

/** Another spelling of the query rather than a rhyme: the same syllables, at most differing in a first consonant writers swap (`jindagi` for `zindagi`). */
function isRespelling(query: readonly Syllable[], candidate: readonly Syllable[]): boolean {
  if (query.length !== candidate.length || query.length === 0) return false;
  return query.every((syllable, index) => {
    const other = candidate[index];
    if (other === undefined) return false;
    const sameRest =
      syllable.nucleus === other.nucleus && syllable.coda.join() === other.coda.join();
    if (index > 0 || syllable.onset.join() === other.onset.join())
      return sameRest && syllable.onset.join() === other.onset.join();
    return sameRest && CONFUSABLE_ONSETS.has(`${syllable.onset.join("")}|${other.onset.join("")}`);
  });
}
const ASSONANCE_BUCKET_CAP = 120;

function matchesFilter(kind: RhymeKind, chain: number, filter: FinderFilter): boolean {
  if (kind === "identical" || kind === "none" || kind === "weak") return false;
  if (filter === "perfect") return kind === "perfect";
  if (filter === "slant") return kind === "slant" || kind === "assonance";
  if (filter === "multi") return chain >= 2 && isRhyme({ kind, chain });
  return true;
}

function matchesSyllables(count: number, wanted: FinderSyllables): boolean {
  if (wanted === "any") return true;
  if (wanted === "4+") return count >= 4;
  return count === wanted;
}

function variantsOf(headword: string, data: EngineData): Set<string> {
  const out = new Set<string>([headword]);
  for (const [variant, target] of data.ruVariants) if (target === headword) out.add(variant);
  return out;
}

/** Ranked rhymes for a word or phrase from both packs (FR-LYR-16): by kind, then chain length, score and word frequency. */
export function findRhymesIn(
  context: EngineContext,
  query: string,
  options: FinderOptions = {},
): FinderResult {
  const trimmed = query.trim();
  if (trimmed.length > FINDER_QUERY_MAX)
    return { query: trimmed, key: "", candidates: [], reason: "too_long" };
  if (!tokenize(trimmed).some((token) => token.kind === "word")) {
    return { query: trimmed, key: "", candidates: [], reason: "no_word" };
  }
  const data = context.data;
  const phrase = phraseFromText(context, trimmed);
  if (phrase === null) return { query: trimmed, key: "", candidates: [], reason: "no_word" };
  const key =
    phrase.sides[0]?.syllables.length === undefined
      ? ""
      : readableTail(phrase.sides[0].syllables, 1);
  if (data === null) return { query: trimmed, key, candidates: [], reason: "no_data" };
  const filter = options.filter ?? "all";
  const languages = new Set(options.languages ?? ["ru", "en"]);
  const wantedSyllables = options.syllables ?? "any";
  const limit = options.limit ?? FINDER_RESULT_LIMIT;
  const identities = new Set(phrase.sides.map((side) => side.identity));
  const lastWord = phrase.words.at(-1) ?? "";
  const excluded = new Set<string>([lastWord, ...identities]);
  for (const identity of identities)
    for (const variant of variantsOf(identity, data)) excluded.add(variant);

  const pool = new Map<string, IndexedWord>();
  for (const side of phrase.sides) {
    const last = side.syllables.at(-1);
    if (last === undefined) continue;
    const vowelClass = vowelClassOf(last.nucleus);
    const coda = last.coda.at(-1);
    const codaKey = coda === undefined || coda === "H" ? "" : (bucketCoda(coda) ?? "");
    for (const neighbourVowel of NEIGHBOUR_VOWEL_CLASSES[vowelClass] ?? [vowelClass]) {
      for (const [bucketKey, words] of data.index.buckets) {
        const [bucketVowel = "", bucketCodaKey = ""] = bucketKey.split("|");
        if (bucketVowel !== neighbourVowel) continue;
        const exact = bucketVowel === vowelClass && bucketCodaKey === codaKey;
        const near = (CODA_NEIGHBOURS[codaKey] ?? []).includes(bucketCodaKey);
        const cap = exact
          ? words.length
          : near
            ? NEIGHBOUR_BUCKET_CAP
            : bucketVowel === vowelClass
              ? ASSONANCE_BUCKET_CAP
              : 0;
        for (const word of words.slice(0, cap)) {
          if (!languages.has(word.lang) || excluded.has(word.text)) continue;
          pool.set(`${word.lang}:${word.text}`, word);
        }
      }
    }
  }

  const scored: RhymeCandidate[] = [];
  for (const word of pool.values()) {
    if (!matchesSyllables(word.syllables.length, wantedSyllables)) continue;
    if (data.stopwords.ru.has(word.text) || data.stopwords.en.has(word.text)) continue;
    if (phrase.sides.some((side) => isRespelling(side.syllables, word.syllables))) continue;
    const result = scoreSides(phrase.sides, [
      { syllables: word.syllables, lang: word.lang, identity: word.text, estimated: false },
    ]);
    if (!matchesFilter(result.kind, result.chain, filter)) continue;
    const candidate: RhymeCandidate = {
      text: word.text,
      lang: word.lang,
      score: result.score,
      kind: result.kind,
      chain: result.chain,
      syllables: word.syllables.length,
      rank: word.rank,
      reason: result.explain,
    };
    scored.push(word.dialect === undefined ? candidate : { ...candidate, dialect: word.dialect });
  }
  scored.sort(
    (a, b) =>
      KIND_RANK[b.kind] - KIND_RANK[a.kind] ||
      b.chain - a.chain ||
      b.score - a.score ||
      a.rank - b.rank ||
      (a.text < b.text ? -1 : a.text > b.text ? 1 : 0),
  );
  const seen = new Set<string>();
  const candidates: RhymeCandidate[] = [];
  for (const candidate of scored) {
    if (seen.has(candidate.text)) continue;
    seen.add(candidate.text);
    candidates.push(candidate);
    if (candidates.length >= limit) break;
  }
  return { query: trimmed, key, candidates, reason: null };
}

function bucketCoda(coda: string): string | undefined {
  const classes: Readonly<Record<string, string>> = {
    P: "p",
    B: "p",
    T: "t",
    D: "t",
    TH: "t",
    DH: "t",
    K: "k",
    G: "k",
    X: "k",
    GH: "k",
    F: "f",
    V: "f",
    S: "s",
    Z: "s",
    SH: "s",
    ZH: "s",
    CH: "ch",
    JH: "ch",
    M: "m",
    N: "n",
    NG: "n",
    L: "l",
    R: "r",
    Y: "y",
  };
  return classes[coda];
}

export function findRhymes(
  query: string,
  data: EngineData | null | undefined,
  options: FinderOptions = {},
): FinderResult {
  return findRhymesIn(makeContext(data), query, options);
}
