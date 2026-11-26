import { tailClass, vowelClassOf } from "./families.js";
import type { Dialect, Lang, Syllable } from "./phones.js";

export interface IndexedWord {
  readonly text: string;
  readonly lang: Extract<Lang, "ru" | "en">;
  readonly dialect?: Dialect;
  readonly syllables: readonly Syllable[];
  readonly rank: number;
  readonly rare: boolean;
  /** The spelling, read by the rules, ends on the same coda as the word sounds; false for `aad` (آڑ, said with the flap). */
  readonly spelledAsSaid: boolean;
}

/** Words grouped by rhyme tail (`aa|r`), each bucket in frequency order; word-final `aa.ii`, `aa.o`, `o.ii` are also filed under the diphthong they sound like. */
export interface RhymeIndex {
  readonly buckets: ReadonlyMap<string, readonly IndexedWord[]>;
  readonly chains: ReadonlyMap<string, readonly IndexedWord[]>;
  readonly size: number;
}

/** The last two syllables' classes (`a|ee|`), the key that finds multisyllabic candidates without scanning a whole tail bucket. */
export function chainClass(syllables: readonly Syllable[]): string | null {
  const before = syllables.at(-2);
  if (before === undefined) return null;
  return `${vowelClassOf(before.nucleus)}|${tailClass(syllables)}`;
}

const HIATUS_CLASS: readonly (readonly [string, string, string])[] = [
  ["AA", "II", "ay"],
  ["AA", "O", "ow"],
  ["O", "II", "oy"],
];

function hiatusClass(syllables: readonly Syllable[]): string | null {
  const last = syllables.at(-1);
  const before = syllables.at(-2);
  if (last === undefined || before === undefined || last.onset.length > 0 || before.coda.length > 0)
    return null;
  const match = HIATUS_CLASS.find(
    ([first, second]) => first === before.nucleus && second === last.nucleus,
  );
  if (match === undefined) return null;
  const coda = tailClass(syllables).split("|")[1] ?? "";
  return `${match[2]}|${coda}`;
}

export function buildRhymeIndex(words: readonly IndexedWord[]): RhymeIndex {
  const buckets = new Map<string, IndexedWord[]>();
  const chains = new Map<string, IndexedWord[]>();
  const add = (
    key: string,
    word: IndexedWord,
    into: Map<string, IndexedWord[]> = buckets,
  ): void => {
    const list = into.get(key);
    if (list === undefined) into.set(key, [word]);
    else list.push(word);
  };
  for (const word of words) {
    if (word.syllables.length === 0) continue;
    add(tailClass(word.syllables), word);
    const hiatus = hiatusClass(word.syllables);
    if (hiatus !== null) add(hiatus, word);
    const chain = chainClass(word.syllables);
    if (chain !== null) add(chain, word, chains);
  }
  const byRank = (a: IndexedWord, b: IndexedWord): number =>
    a.rank - b.rank || (a.text < b.text ? -1 : 1);
  for (const list of buckets.values()) list.sort(byRank);
  for (const list of chains.values()) list.sort(byRank);
  return { buckets, chains, size: words.length };
}

export function lastVowelClass(syllables: readonly Syllable[]): string {
  const last = syllables.at(-1);
  return last === undefined ? "" : vowelClassOf(last.nucleus);
}
