import { encodeSyllables, keyOf, type Consonant, type Syllable, type Vowel } from "../../src/engine/phones.js";
import { romanUrduRules } from "../../src/engine/ru-rules.js";
import { urduScriptSyllables } from "../../src/engine/script.js";

export const HEADWORDS_MAX = 20_000;
const INFORMAL_WEIGHT = 3;
const MIN_SENTENCE_EVIDENCE = 2;
const PREFERRED_ANNOTATOR_SHARE_DIVISOR = 2;
const ROMAN = /^[a-z]+$/u;
const NOON_GHUNNA = "ں";
const NOON = "ن";
const FLAP = "ڑ";

const LENGTHENED: Readonly<Partial<Record<Vowel, Vowel>>> = { A: "AA", I: "II", U: "UU" };
const LONG: ReadonlySet<Vowel> = new Set(["AA", "II", "UU", "O", "E", "AE", "AU"]);

export interface LexiconRow {
  readonly headword: string;
  readonly code: string;
  readonly tags: readonly string[];
  readonly variants: readonly string[];
  readonly score: number;
}

export interface VariantPair {
  readonly a: string;
  readonly b: string;
  readonly native: string;
  readonly attested: boolean;
}

export interface LexiconInput {
  readonly urdu: readonly (readonly [string, string, number])[];
  readonly punjabi: readonly (readonly [string, string, number])[];
  readonly informal: ReadonlyMap<string, number>;
  readonly sentences: ReadonlyMap<string, number>;
  readonly ruwvGroups: readonly { readonly forms: readonly string[]; readonly common: string }[];
  /** Every curated word and variant, mapped to its curated headword. */
  readonly curated: ReadonlyMap<string, string>;
  readonly english: ReadonlySet<string>;
}

interface Entry {
  readonly native: string;
  readonly romans: ReadonlyMap<string, number>;
  readonly canonical: string;
  readonly attested: number;
}

const FINAL_Y = /([^aeiou])y$/u;

/** Among the spellings at least half as many annotators gave as the top one, the one people write most in informal text; a stray annotator spelling that happens to be a common word (`bhai` for بھرے) never wins. When a final `-y` and the `-i` spelling of the same word are both attested, `-i` wins (`namaindagi`, not `namaindagy`). */
function preferredSpelling(romans: ReadonlyMap<string, number>, informal: ReadonlyMap<string, number>): string | undefined {
  const top = Math.max(...romans.values());
  const best = [...romans.entries()]
    .filter(([, count]) => count * PREFERRED_ANNOTATOR_SHARE_DIVISOR >= top)
    .sort((a, b) => (informal.get(b[0]) ?? 0) - (informal.get(a[0]) ?? 0) || b[1] - a[1] || a[0].length - b[0].length || (a[0] < b[0] ? -1 : 1))[0]?.[0];
  if (best === undefined || !FINAL_Y.test(best)) return best;
  const withI = best.replace(FINAL_Y, "$1i");
  return romans.has(withI) ? withI : best;
}

function group(rows: readonly (readonly [string, string, number])[], informal: ReadonlyMap<string, number>): Entry[] {
  const byNative = new Map<string, Map<string, number>>();
  for (const [native, roman, count] of rows) {
    const spelling = roman.toLowerCase();
    if (!ROMAN.test(spelling)) continue;
    const romans = byNative.get(native) ?? new Map<string, number>();
    romans.set(spelling, (romans.get(spelling) ?? 0) + count);
    byNative.set(native, romans);
  }
  const entries: Entry[] = [];
  for (const [native, romans] of byNative) {
    const canonical = preferredSpelling(romans, informal);
    if (canonical === undefined) continue;
    entries.push({ native, romans, canonical, attested: [...romans.values()].reduce((sum, count) => sum + count, 0) });
  }
  return entries;
}

function replaceFlap(syllable: Syllable, script: Syllable): Syllable {
  const swap = (mine: readonly Consonant[], theirs: readonly Consonant[]): Consonant[] =>
    mine.map((phone, index) => (phone === "D" && theirs[index] === "R" ? "R" : phone));
  return { ...syllable, onset: swap(syllable.onset, script.onset), coda: swap(syllable.coda, script.coda) };
}

/** Rules on the most-attested romanization, corrected from the Urdu-script form: written long vowels lengthen short ones, `ں` nasalises the end, `ن` undoes a guessed nasal, `ڑ` turns a `d` into the flap. */
export function scriptInformed(roman: string, native: string): Syllable[] {
  const rules = romanUrduRules(roman).syllables;
  const script = urduScriptSyllables(native);
  let out = rules.map((syllable) => ({ ...syllable }));
  if (script.length === out.length) {
    out = out.map((syllable, index) => {
      const written = script[index];
      if (written === undefined) return syllable;
      const longer = LENGTHENED[syllable.nucleus];
      let next = longer !== undefined && LONG.has(written.nucleus) ? { ...syllable, nucleus: longer } : syllable;
      if (native.includes(FLAP)) next = replaceFlap(next, written);
      return next;
    });
  }
  const last = out.at(-1);
  if (last !== undefined) {
    const lastLetter = Array.from(native).at(-1);
    if (lastLetter === NOON_GHUNNA) {
      const coda = last.coda.at(-1) === "N" ? last.coda.slice(0, -1) : last.coda;
      out[out.length - 1] = { ...last, nasal: true, coda };
    } else if (lastLetter === NOON && last.nasal && last.coda.length === 0) {
      out[out.length - 1] = { ...last, nasal: false, coda: ["N"] };
    }
  }
  return out;
}

const MIN_ANNOTATORS = 2;

/** A romanization people really write: seen in informal text, or given by at least two Dakshina annotators. */
function used(spelling: string, entry: Entry, input: LexiconInput): boolean {
  return (input.informal.get(spelling) ?? 0) > 0 || (entry.romans.get(spelling) ?? 0) >= MIN_ANNOTATORS;
}

function rulesKey(spelling: string): string {
  return keyOf(romanUrduRules(spelling).syllables);
}

function evidence(romans: Iterable<string>, input: LexiconInput): { informal: number; sentences: number } {
  let informal = 0;
  let sentences = 0;
  for (const roman of romans) {
    informal += input.informal.get(roman) ?? 0;
    sentences += input.sentences.get(roman) ?? 0;
  }
  return { informal, sentences };
}

interface Building {
  readonly headword: string;
  readonly syllables: readonly Syllable[];
  readonly tags: string[];
  readonly variants: string[];
  score: number;
  readonly attested: number;
}

/** The generated Roman Urdu lexicon of §5 plus every attested variant pair (for the agreement figures and the sample fixture). */
export function buildLexicon(input: LexiconInput): { rows: LexiconRow[]; pairs: VariantPair[] } {
  const headwords = new Map<string, Building>();
  const claimed = new Map<string, string>();
  const taken = (spelling: string): boolean => headwords.has(spelling) || claimed.has(spelling) || input.curated.has(spelling);
  const claimable = (spelling: string): boolean => !taken(spelling) && !input.english.has(spelling);
  const pairs: VariantPair[] = [];
  const folded = new Map<string, Building>();
  /** A group whose preferred spelling is curated is that curated word: its other used spellings become the word's variants and its evidence ranks it, so a misspelling never stands beside its word. */
  const foldIntoCurated = (owner: string, spellings: readonly string[], score: number, attested: number): void => {
    const known = folded.get(owner);
    const target: Building = {
      headword: owner,
      syllables: [],
      tags: [],
      variants: known?.variants ?? [],
      score: Math.max(known?.score ?? 0, score),
      attested: Math.max(known?.attested ?? 0, attested),
    };
    folded.set(owner, target);
    const key = rulesKey(owner);
    for (const spelling of spellings) {
      if (spelling === owner || !claimable(spelling) || canonicals.has(spelling) || rulesKey(spelling) === key) continue;
      target.variants.push(spelling);
      claimed.set(spelling, owner);
    }
  };
  const canonicals = new Set(group(input.urdu, input.informal).map((entry) => entry.canonical));
  const urdu = group(input.urdu, input.informal)
    .map((entry) => ({ entry, ...evidence(entry.romans.keys(), input) }))
    .sort((a, b) => b.informal - a.informal || b.sentences - a.sentences || b.entry.attested - a.entry.attested || (a.entry.native < b.entry.native ? -1 : 1));
  for (const { entry, informal, sentences } of urdu) {
    const spellings = [...entry.romans.keys()].sort();
    for (let i = 0; i < spellings.length; i++) {
      for (let j = i + 1; j < spellings.length; j++) {
        const a = spellings[i];
        const b = spellings[j];
        if (a === undefined || b === undefined) continue;
        const attested = used(a, entry, input) && used(b, entry, input) && informal > 0;
        pairs.push({ a, b, native: entry.native, attested });
      }
    }
    if (informal === 0 && sentences < MIN_SENTENCE_EVIDENCE) continue;
    const curatedOwner = input.curated.get(entry.canonical);
    if (curatedOwner !== undefined) {
      foldIntoCurated(curatedOwner, spellings.filter((spelling) => used(spelling, entry, input)), informal * INFORMAL_WEIGHT + sentences, entry.attested);
      continue;
    }
    if (!claimable(entry.canonical)) continue;
    const syllables = scriptInformed(entry.canonical, entry.native);
    const building: Building = {
      headword: entry.canonical,
      syllables,
      tags: [],
      variants: [],
      score: informal * INFORMAL_WEIGHT + sentences,
      attested: entry.attested,
    };
    headwords.set(entry.canonical, building);
    const key = keyOf(syllables);
    for (const spelling of spellings) {
      if (spelling === entry.canonical || !claimable(spelling) || canonicals.has(spelling) || !used(spelling, entry, input)) continue;
      if (rulesKey(spelling) === key) continue;
      building.variants.push(spelling);
      claimed.set(spelling, entry.canonical);
    }
  }
  for (const { forms, common } of input.ruwvGroups) {
    const members = [...new Set([common, ...forms])].filter((form) => ROMAN.test(form));
    const owner = members.map((form) => (headwords.has(form) ? form : claimed.get(form))).find((form) => form !== undefined);
    const informal = members.reduce((sum, form) => sum + (input.informal.get(form) ?? 0), 0);
    if (owner === undefined) {
      if (!claimable(common) || !ROMAN.test(common) || informal === 0) continue;
      const syllables = romanUrduRules(common).syllables;
      const building: Building = { headword: common, syllables, tags: [], variants: [], score: informal * INFORMAL_WEIGHT, attested: 0 };
      headwords.set(common, building);
      for (const form of members) {
        if (form === common || !claimable(form) || rulesKey(form) === keyOf(syllables)) continue;
        building.variants.push(form);
        claimed.set(form, common);
      }
      continue;
    }
    const target = headwords.get(owner);
    if (target === undefined) continue;
    const key = keyOf(target.syllables);
    for (const form of members) {
      if (!claimable(form) || rulesKey(form) === key) continue;
      target.variants.push(form);
      claimed.set(form, owner);
    }
  }
  for (const entry of group(input.punjabi, input.informal)) {
    const { informal } = evidence(entry.romans.keys(), input);
    if (informal === 0) continue;
    const curatedOwner = input.curated.get(entry.canonical);
    if (curatedOwner !== undefined) {
      foldIntoCurated(curatedOwner, [...entry.romans.keys()].filter((spelling) => used(spelling, entry, input)), informal * INFORMAL_WEIGHT, entry.attested);
      continue;
    }
    if (taken(entry.canonical) || input.english.has(entry.canonical)) continue;
    const syllables = romanUrduRules(entry.canonical).syllables;
    const building: Building = { headword: entry.canonical, syllables, tags: ["pa"], variants: [], score: informal * INFORMAL_WEIGHT, attested: entry.attested };
    headwords.set(entry.canonical, building);
    for (const spelling of entry.romans.keys()) {
      if (spelling === entry.canonical || !claimable(spelling) || rulesKey(spelling) === keyOf(syllables)) continue;
      building.variants.push(spelling);
      claimed.set(spelling, entry.canonical);
    }
  }
  /** A headword spelled with a final `-y` gives way to the `-i` spelling of the same sound when that spelling is attested too, in any group: `namaindagi`, `lagi`, `jagi`. */
  const attestedRomans = new Set(input.urdu.map(([, roman]) => roman.toLowerCase()));
  for (const [spelling, building] of [...headwords]) {
    if (!FINAL_Y.test(spelling)) continue;
    const preferred = spelling.replace(FINAL_Y, "$1i");
    if (!attestedRomans.has(preferred) || rulesKey(preferred) !== rulesKey(spelling)) continue;
    const curatedOwner = input.curated.get(preferred);
    const existing = headwords.get(preferred);
    if (curatedOwner === undefined && existing === undefined && !claimable(preferred)) continue;
    headwords.delete(spelling);
    for (const variant of building.variants) claimed.delete(variant);
    const owner = curatedOwner ?? preferred;
    const target = existing ?? { ...building, headword: preferred };
    if (curatedOwner !== undefined) foldIntoCurated(owner, building.variants, building.score, building.attested);
    else if (existing === undefined) headwords.set(preferred, target);
    else target.variants.push(...building.variants);
    if (curatedOwner === undefined) for (const variant of building.variants) claimed.set(variant, owner);
  }
  const rows = [...headwords.values(), ...folded.values()]
    .sort((a, b) => b.score - a.score || b.attested - a.attested || (a.headword < b.headword ? -1 : 1))
    .slice(0, HEADWORDS_MAX)
    .map((building) => {
      const rules = keyOf(romanUrduRules(building.headword).syllables);
      return {
        headword: building.headword,
        code: building.syllables.length === 0 || keyOf(building.syllables) === rules ? "" : encodeSyllables(building.syllables),
        tags: building.tags,
        variants: [...building.variants].sort(),
        score: building.score,
      };
    });
  return { rows, pairs };
}
