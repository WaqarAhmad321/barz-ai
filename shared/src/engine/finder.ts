import { makeContext, phraseFromText, type EngineContext } from "./context.js";
import type { EngineData } from "./data.js";
import { vowelClassOf } from "./families.js";
import type { Dialect, Syllable } from "./phones.js";
import { readableTail } from "./readable.js";
import { chainClass, type IndexedWord } from "./rhyme-index.js";
import {
  KIND_RANK,
  explainRanked,
  isRhyme,
  rankSides,
  type RankedPair,
  type RhymeKind,
} from "./score.js";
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
  readonly rare: boolean;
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
/** Coda classes that can still reach slant against each other under the weights; every other bucket can only give assonance. */
const CODA_NEIGHBOURS: Readonly<Record<string, readonly string[]>> = {
  "": ["", "n"],
  r: ["r", "l"],
  n: ["n", "m", ""],
  m: ["m", "n"],
  t: ["t", "k", "p"],
  k: ["k", "t", "p"],
  p: ["p", "t", "k", "f"],
  l: ["l", "r"],
  s: ["s"],
  f: ["f", "p"],
  ch: ["ch"],
  y: ["y"],
};
const NEIGHBOUR_BUCKET_CAP = 400;
const EXACT_BUCKET_CAP = 1500;
/** Words past this frequency rank in both packs, and names, are rare: they rank a little lower and carry a chip. */
const RARE_RANK = 20_000;
const RARE_PENALTY = 0.05;
/** Up to a third of the results are kept for multisyllabic rhymes, so the finder's Multi group is never crowded out by one-syllable matches that score higher. */
const MULTI_SHARE_DIVISOR = 3;
/** Slurs and the crudest sexual words stay pronounceable and scorable but are never offered as suggestions. */
const NEVER_SUGGESTED: ReadonlySet<string> = new Set([
  "nigger",
  "nigga",
  "niggas",
  "faggot",
  "fag",
  "retard",
  "retarded",
  "chink",
  "spic",
  "kike",
  "tranny",
  "paki",
  "pussy",
  "cunt",
  "whore",
  "slut",
  "rape",
  "raped",
  "rapist",
]);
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
const ASSONANCE_BUCKET_CAP = 80;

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
  return new Set<string>([headword, ...(data.variantsOf.get(headword) ?? [])]);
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
  const exactCap = wantedSyllables === "any" ? EXACT_BUCKET_CAP : Number.POSITIVE_INFINITY;
  for (const side of phrase.sides) {
    const chain = chainClass(side.syllables);
    for (const word of chain === null
      ? []
      : (data.index.chains.get(chain) ?? []).slice(0, EXACT_BUCKET_CAP)) {
      if (languages.has(word.lang) && !excluded.has(word.text))
        pool.set(`${word.lang}:${word.text}`, word);
    }
  }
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
          ? exactCap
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

  const scored: { candidate: Omit<RhymeCandidate, "reason">; ranked: RankedPair }[] = [];
  for (const word of pool.values()) {
    if (!matchesSyllables(word.syllables.length, wantedSyllables)) continue;
    if (data.stopwords.ru.has(word.text) || data.stopwords.en.has(word.text)) continue;
    if (data.shorthand.has(word.text) || !/[aeiou]/u.test(word.text)) continue;
    if (NEVER_SUGGESTED.has(word.text) || !word.spelledAsSaid) continue;
    if (phrase.sides.some((side) => isRespelling(side.syllables, word.syllables))) continue;
    const ranked = rankSides(phrase.sides, [
      { syllables: word.syllables, lang: word.lang, identity: word.text, estimated: false },
    ]);
    if (ranked === null || !matchesFilter(ranked.result.kind, ranked.result.chain, filter))
      continue;
    const candidate = {
      text: word.text,
      lang: word.lang,
      score: ranked.result.score,
      kind: ranked.result.kind,
      chain: ranked.result.chain,
      syllables: word.syllables.length,
      rank: word.rank,
      rare: word.rank > RARE_RANK || word.rare,
    };
    scored.push({
      candidate: word.dialect === undefined ? candidate : { ...candidate, dialect: word.dialect },
      ranked,
    });
  }
  const rankingScore = (candidate: Omit<RhymeCandidate, "reason">): number =>
    candidate.score - (candidate.rare ? RARE_PENALTY : 0);
  scored.sort(
    ({ candidate: a }, { candidate: b }) =>
      KIND_RANK[b.kind] - KIND_RANK[a.kind] ||
      rankingScore(b) - rankingScore(a) ||
      a.rank - b.rank ||
      (a.text < b.text ? -1 : a.text > b.text ? 1 : 0),
  );
  const unique: typeof scored = [];
  const seen = new Set<string>();
  for (const entry of scored) {
    if (seen.has(entry.candidate.text)) continue;
    seen.add(entry.candidate.text);
    unique.push(entry);
  }
  const multiSlots = Math.floor(limit / MULTI_SHARE_DIVISOR);
  const chosen = new Set<(typeof unique)[number]>();
  for (const lang of languages) {
    const quota = Math.ceil(multiSlots / languages.size);
    for (const entry of unique
      .filter(({ candidate }) => candidate.chain >= 2 && candidate.lang === lang)
      .slice(0, quota)) {
      chosen.add(entry);
    }
  }
  for (const entry of unique) {
    if (chosen.size >= limit) break;
    chosen.add(entry);
  }
  const candidates: RhymeCandidate[] = unique
    .filter((entry) => chosen.has(entry))
    .map(({ candidate, ranked }) => ({ ...candidate, reason: explainRanked(ranked) }));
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
