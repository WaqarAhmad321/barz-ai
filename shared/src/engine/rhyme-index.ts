import { tailClass, vowelClassOf } from "./families.js";
import type { Dialect, Lang, Syllable } from "./phones.js";

export interface IndexedWord {
  readonly text: string;
  readonly lang: Extract<Lang, "ru" | "en">;
  readonly dialect?: Dialect;
  readonly syllables: readonly Syllable[];
  readonly rank: number;
}

/** Words grouped by rhyme tail (`aa|r`), each bucket in frequency order; word-final `aa.ii`, `aa.o`, `o.ii` are also filed under the diphthong they sound like. */
export interface RhymeIndex {
  readonly buckets: ReadonlyMap<string, readonly IndexedWord[]>;
  readonly size: number;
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
  const add = (key: string, word: IndexedWord): void => {
    const list = buckets.get(key);
    if (list === undefined) buckets.set(key, [word]);
    else list.push(word);
  };
  for (const word of words) {
    if (word.syllables.length === 0) continue;
    add(tailClass(word.syllables), word);
    const hiatus = hiatusClass(word.syllables);
    if (hiatus !== null) add(hiatus, word);
  }
  for (const list of buckets.values())
    list.sort((a, b) => a.rank - b.rank || (a.text < b.text ? -1 : 1));
  return { buckets, size: words.length };
}

export function lastVowelClass(syllables: readonly Syllable[]): string {
  const last = syllables.at(-1);
  return last === undefined ? "" : vowelClassOf(last.nucleus);
}
