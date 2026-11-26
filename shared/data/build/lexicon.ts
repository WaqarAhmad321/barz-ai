import { encodeSyllables, keyOf, type Consonant, type Syllable, type Vowel } from "../../src/engine/phones.js";
import { romanUrduRules } from "../../src/engine/ru-rules.js";
import { urduScriptSyllables } from "../../src/engine/script.js";

export const HEADWORDS_MAX = 20_000;
const INFORMAL_WEIGHT = 3;
const MIN_SENTENCE_EVIDENCE = 2;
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
  readonly curated: ReadonlySet<string>;
  readonly english: ReadonlyMap<string, readonly Consonant[]>;
}

interface Entry {
  readonly native: string;
  readonly romans: ReadonlyMap<string, number>;
  readonly canonical: string;
  readonly attested: number;
}

function group(rows: readonly (readonly [string, string, number])[]): Entry[] {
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
    const ranked = [...romans.entries()].sort((a, b) => b[1] - a[1] || a[0].length - b[0].length || (a[0] < b[0] ? -1 : 1));
    const canonical = ranked[0]?.[0];
    if (canonical === undefined) continue;
    entries.push({ native, romans, canonical, attested: ranked.reduce((sum, [, count]) => sum + count, 0) });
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
const LOAN_MIN_LETTERS = 4;
const SKELETON: Readonly<Partial<Record<Consonant, string>>> = {
  P: "p", B: "p", T: "t", D: "t", TH: "t", DH: "t", K: "k", G: "k", X: "k", GH: "k", F: "f",
  S: "s", Z: "s", SH: "s", ZH: "s", CH: "c", JH: "c", M: "m", N: "n", NG: "n", L: "l", R: "r",
};

function skeleton(consonants: readonly Consonant[]): string {
  return consonants.map((phone) => SKELETON[phone] ?? "").join("");
}

/** An English word written in Urdu script (روڈ, سٹریٹ, ہائی): its romanization is an English pack word and the script's consonants match the English ones. */
function isLoan(roman: string, native: string, input: LexiconInput): boolean {
  const english = input.english.get(roman);
  if (english === undefined) return false;
  const script = urduScriptSyllables(native).flatMap((syllable) => [...syllable.onset, ...syllable.coda]);
  const englishSkeleton = skeleton(english);
  if (englishSkeleton.length === 0 && roman.length < LOAN_MIN_LETTERS) return false;
  return skeleton(script) === englishSkeleton;
}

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
  const canonicals = new Set(group(input.urdu).map((entry) => entry.canonical));
  const urdu = group(input.urdu)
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
    if (taken(entry.canonical) || isLoan(entry.canonical, entry.native, input)) continue;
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
      if (taken(common) || !ROMAN.test(common) || informal === 0) continue;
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
  for (const entry of group(input.punjabi)) {
    const { informal } = evidence(entry.romans.keys(), input);
    if (informal === 0 || taken(entry.canonical) || input.english.has(entry.canonical)) continue;
    const syllables = romanUrduRules(entry.canonical).syllables;
    const building: Building = { headword: entry.canonical, syllables, tags: ["pa"], variants: [], score: informal * INFORMAL_WEIGHT, attested: entry.attested };
    headwords.set(entry.canonical, building);
    for (const spelling of entry.romans.keys()) {
      if (spelling === entry.canonical || !claimable(spelling) || rulesKey(spelling) === keyOf(syllables)) continue;
      building.variants.push(spelling);
      claimed.set(spelling, entry.canonical);
    }
  }
  const rows = [...headwords.values()]
    .sort((a, b) => b.score - a.score || b.attested - a.attested || (a.headword < b.headword ? -1 : 1))
    .slice(0, HEADWORDS_MAX)
    .map((building) => {
      const rules = keyOf(romanUrduRules(building.headword).syllables);
      return {
        headword: building.headword,
        code: keyOf(building.syllables) === rules ? "" : encodeSyllables(building.syllables),
        tags: building.tags,
        variants: [...building.variants].sort(),
        score: building.score,
      };
    });
  return { rows, pairs };
}
