import { makeContext, phraseOf, pronounceIn, type EngineContext, type Phrase } from "./context.js";
import type { EngineData } from "./data.js";
import { vowelClassOf } from "./families.js";
import { detectLanguage } from "./langid.js";
import {
  flatPhones,
  isVowel,
  type Dialect,
  type Lang,
  type Pronunciation,
  type Syllable,
} from "./phones.js";
import { readableTail } from "./readable.js";
import { chainClass, echoClass, type IndexedWord } from "./rhyme-index.js";
import {
  KIND_RANK,
  explainRanked,
  isRhyme,
  rankSides,
  type RankedPair,
  type RhymeKind,
} from "./score.js";
import { tokenize } from "./tokenize.js";
import {
  FINDER_ASSONANCE_BUCKET_CAP,
  FINDER_CHAIN_BUCKET_CAP,
  FINDER_EXACT_BUCKET_CAP,
  FINDER_MULTI_SHARE_DIVISOR,
  FINDER_NEIGHBOUR_BUCKET_CAP,
  FINDER_QUERY_MAX,
  FINDER_RESULT_LIMIT,
  RARE_PENALTY,
} from "./weights.js";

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

/** How much of the query's ending a multisyllabic candidate repeats: sounds counted back from the end while they agree (vowels by class, consonants exactly). `bandagi` echoes five sounds of `zindagi`, `kabhi` one; a one-syllable rhyme echoes nothing, since a shared onset there is repetition. */
function echoOf(a: readonly Syllable[], b: readonly Syllable[], chain: number): number {
  if (chain < 2) return 0;
  const left = flatPhones(a);
  const right = flatPhones(b);
  let echo = 0;
  for (let offset = 1; offset <= Math.min(left.length, right.length); offset++) {
    const x = left[left.length - offset];
    const y = right[right.length - offset];
    if (x === undefined || y === undefined) break;
    const same = x === y || (isVowel(x) && isVowel(y) && vowelClassOf(x) === vowelClassOf(y));
    if (!same) break;
    echo++;
  }
  return echo;
}

/** A one-letter slip of the query's spelling rather than another word: one letter dropped after the first (`zidagi`) or two neighbours swapped. */
function isTypoOf(query: string, candidate: string): boolean {
  if (query.length === candidate.length) {
    const differ: number[] = [];
    for (let index = 0; index < query.length; index++)
      if (query[index] !== candidate[index]) differ.push(index);
    const [first, second] = differ;
    return (
      differ.length === 2 &&
      first !== undefined &&
      second === first + 1 &&
      query[first] === candidate[second] &&
      query[second] === candidate[first]
    );
  }
  const [longer, shorter] =
    query.length > candidate.length ? [query, candidate] : [candidate, query];
  if (longer.length !== shorter.length + 1 || !longer.startsWith(shorter.slice(0, 1))) return false;
  for (let index = 1; index < longer.length; index++) {
    if (longer.slice(0, index) + longer.slice(index + 1) === shorter) return true;
  }
  return false;
}

function isParticle(word: QueryWord, data: EngineData | null): boolean {
  if (data === null) return false;
  if (word.lang === "ru") return data.stopwords.ru.has(word.norm);
  if (word.lang === "en") return data.stopwords.en.has(word.norm);
  return data.stopwords.ru.has(word.norm) || data.stopwords.en.has(word.norm);
}

interface QueryWord {
  readonly norm: string;
  readonly lang: Lang | undefined;
}

/** The query's sound: its last content word with the words before it, trailing particles dropped (`street pe` rhymes on `street`); a word both packs know is read both ways (`sun`). */
function queryPhrase(context: EngineContext, text: string): Phrase | null {
  const tokens = tokenize(text);
  const labels = detectLanguage(tokens, context.data);
  const words: QueryWord[] = [];
  tokens.forEach((token, index) => {
    if (token.kind !== "word") return;
    const lang = labels[index]?.lang;
    words.push({
      norm: token.norm,
      lang: lang === undefined || lang === "none" ? undefined : lang,
    });
  });
  let anchor = words.length - 1;
  while (anchor > 0 && isParticle(words[anchor] ?? { norm: "", lang: undefined }, context.data))
    anchor--;
  const parts: (readonly Pronunciation[])[] = [];
  const identities: string[] = [];
  words.slice(0, anchor + 1).forEach((word, index) => {
    const prons =
      index === anchor
        ? [...pronounceIn(context, word.norm)].sort(
            (x, y) => Number(y.lang === word.lang) - Number(x.lang === word.lang),
          )
        : pronounceIn(context, word.norm, word.lang);
    const first = prons[0];
    if (first === undefined) return;
    parts.push(prons);
    identities.push(first.headword ?? first.word);
  });
  if (parts.length === 0) return null;
  return phraseOf(parts, identities.join(" "));
}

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

/** Ranked rhymes for a word or phrase from both packs (FR-LYR-16): by kind, then how much of the ending a multi echoes, chain length, score and word frequency. */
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
  const phrase = queryPhrase(context, trimmed);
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
  const uncapped = wantedSyllables !== "any" || filter === "multi";
  const exactCap = uncapped ? Number.POSITIVE_INFINITY : FINDER_EXACT_BUCKET_CAP;
  const chainCap = uncapped ? Number.POSITIVE_INFINITY : FINDER_CHAIN_BUCKET_CAP;
  const admit = (word: IndexedWord): void => {
    if (languages.has(word.lang) && !excluded.has(word.text))
      pool.set(`${word.lang}:${word.text}`, word);
  };
  for (const side of phrase.sides) {
    const echo = echoClass(side.syllables);
    if (echo !== null) for (const word of data.index.echoes.get(echo) ?? []) admit(word);
    const chain = chainClass(side.syllables);
    if (chain !== null)
      for (const word of (data.index.chains.get(chain) ?? []).slice(0, chainCap)) admit(word);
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
            ? FINDER_NEIGHBOUR_BUCKET_CAP
            : bucketVowel === vowelClass
              ? FINDER_ASSONANCE_BUCKET_CAP
              : 0;
        for (const word of words.slice(0, cap)) admit(word);
      }
    }
  }

  interface Scored {
    readonly candidate: Omit<RhymeCandidate, "reason">;
    readonly ranked: RankedPair;
    readonly echo: number;
  }
  const scored: Scored[] = [];
  for (const word of pool.values()) {
    if (!matchesSyllables(word.syllables.length, wantedSyllables)) continue;
    if (phrase.sides.some((side) => isRespelling(side.syllables, word.syllables))) continue;
    if (isTypoOf(lastWord, word.text)) continue;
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
      rare: word.rare,
    };
    scored.push({
      candidate: word.dialect === undefined ? candidate : { ...candidate, dialect: word.dialect },
      ranked,
      echo: echoOf(ranked.comparison.a, ranked.comparison.b, ranked.result.chain),
    });
  }
  const rankingScore = (candidate: Omit<RhymeCandidate, "reason">): number =>
    candidate.score - (candidate.rare ? RARE_PENALTY : 0);
  scored.sort(
    (left, right) =>
      KIND_RANK[right.candidate.kind] - KIND_RANK[left.candidate.kind] ||
      right.echo - left.echo ||
      right.candidate.chain - left.candidate.chain ||
      rankingScore(right.candidate) - rankingScore(left.candidate) ||
      left.candidate.rank - right.candidate.rank ||
      (left.candidate.text < right.candidate.text
        ? -1
        : left.candidate.text > right.candidate.text
          ? 1
          : 0),
  );
  const unique: typeof scored = [];
  const seen = new Set<string>();
  for (const entry of scored) {
    if (seen.has(entry.candidate.text)) continue;
    seen.add(entry.candidate.text);
    unique.push(entry);
  }
  const multiSlots = Math.floor(limit / FINDER_MULTI_SHARE_DIVISOR);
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
