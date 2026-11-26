export const VOWELS = [
  "I",
  "II",
  "U",
  "UU",
  "E",
  "AE",
  "A",
  "AA",
  "O",
  "AU",
  "AY",
  "AW",
  "OY",
] as const;

export const CONSONANTS = [
  "P",
  "B",
  "T",
  "D",
  "K",
  "G",
  "X",
  "GH",
  "F",
  "V",
  "S",
  "Z",
  "SH",
  "ZH",
  "CH",
  "JH",
  "M",
  "N",
  "NG",
  "L",
  "R",
  "Y",
  "H",
  "TH",
  "DH",
] as const;

export type Vowel = (typeof VOWELS)[number];
export type Consonant = (typeof CONSONANTS)[number];
export type Phone = Vowel | Consonant;

export type Lang = "ru" | "en" | "ur";
export type Dialect = "pa";

export type PronunciationSource =
  "shorthand" | "curated" | "lexicon" | "cmudict" | "override" | "rules" | "g2p" | "script";

export interface Syllable {
  readonly onset: readonly Consonant[];
  readonly nucleus: Vowel;
  readonly coda: readonly Consonant[];
  readonly stress: 0 | 1;
  readonly nasal: boolean;
}

export interface Pronunciation {
  readonly word: string;
  readonly lang: Lang;
  readonly dialect?: Dialect;
  readonly syllables: readonly Syllable[];
  readonly phones: readonly Phone[];
  readonly key: string;
  readonly source: PronunciationSource;
  readonly estimated: boolean;
  readonly headword?: string;
}

const VOWEL_SET: ReadonlySet<string> = new Set(VOWELS);
const CONSONANT_SET: ReadonlySet<string> = new Set(CONSONANTS);

export function isVowel(value: string): value is Vowel {
  return VOWEL_SET.has(value);
}

export function isConsonant(value: string): value is Consonant {
  return CONSONANT_SET.has(value);
}

export const PHONE_IPA: Readonly<Record<Phone, string>> = {
  I: "ɪ",
  II: "iː",
  U: "ʊ",
  UU: "uː",
  E: "eː",
  AE: "ɛː",
  A: "ə",
  AA: "aː",
  O: "oː",
  AU: "ɔː",
  AY: "aɪ",
  AW: "aʊ",
  OY: "ɔɪ",
  P: "p",
  B: "b",
  T: "t",
  D: "d",
  K: "k",
  G: "ɡ",
  X: "x",
  GH: "ɣ",
  F: "f",
  V: "ʋ",
  S: "s",
  Z: "z",
  SH: "ʃ",
  ZH: "ʒ",
  CH: "tʃ",
  JH: "dʒ",
  M: "m",
  N: "n",
  NG: "ŋ",
  L: "l",
  R: "r",
  Y: "j",
  H: "h",
  TH: "θ",
  DH: "ð",
};

/** One-character codes used inside the pack files; `.` separates syllables, `'` precedes a stressed nucleus, `~` follows a nasal one. */
export const PHONE_CHAR: Readonly<Record<Phone, string>> = {
  I: "i",
  II: "I",
  U: "u",
  UU: "U",
  E: "e",
  AE: "E",
  A: "a",
  AA: "A",
  O: "o",
  AU: "O",
  AY: "Y",
  AW: "W",
  OY: "Q",
  P: "p",
  B: "b",
  T: "t",
  D: "d",
  K: "k",
  G: "g",
  X: "x",
  GH: "G",
  F: "f",
  V: "v",
  S: "s",
  Z: "z",
  SH: "S",
  ZH: "Z",
  CH: "c",
  JH: "j",
  M: "m",
  N: "n",
  NG: "N",
  L: "l",
  R: "r",
  Y: "y",
  H: "h",
  TH: "T",
  DH: "D",
};

export const ALL_PHONES: readonly Phone[] = [...VOWELS, ...CONSONANTS];

const CHAR_PHONE: ReadonlyMap<string, Phone> = new Map(
  ALL_PHONES.map((phone) => [PHONE_CHAR[phone], phone]),
);

export const SYLLABLE_MARK = ".";
export const STRESS_MARK = "'";
export const NASAL_MARK = "~";

/** Writes syllables in the pack's one-character code, e.g. `zin.da.gI`, `str'It`. */
export function encodeSyllables(syllables: readonly Syllable[]): string {
  return syllables
    .map(
      (syllable) =>
        syllable.onset.map((phone) => PHONE_CHAR[phone]).join("") +
        (syllable.stress === 1 ? STRESS_MARK : "") +
        PHONE_CHAR[syllable.nucleus] +
        (syllable.nasal ? NASAL_MARK : "") +
        syllable.coda.map((phone) => PHONE_CHAR[phone]).join(""),
    )
    .join(SYLLABLE_MARK);
}

/** Parses the pack's one-character code back into syllables; returns null on any malformed syllable. */
export function decodeSyllables(code: string): Syllable[] | null {
  if (code.length === 0) return null;
  const syllables: Syllable[] = [];
  for (const part of code.split(SYLLABLE_MARK)) {
    const onset: Consonant[] = [];
    const coda: Consonant[] = [];
    let nucleus: Vowel | null = null;
    let stress: 0 | 1 = 0;
    let nasal = false;
    for (const char of part) {
      if (char === STRESS_MARK) {
        stress = 1;
        continue;
      }
      if (char === NASAL_MARK) {
        if (nucleus === null) return null;
        nasal = true;
        continue;
      }
      const phone = CHAR_PHONE.get(char);
      if (phone === undefined) return null;
      if (isVowel(phone)) {
        if (nucleus !== null) return null;
        nucleus = phone;
      } else if (nucleus === null) {
        onset.push(phone);
      } else {
        coda.push(phone);
      }
    }
    if (nucleus === null) return null;
    syllables.push({ onset, nucleus, coda, stress, nasal });
  }
  return syllables;
}

const KEY_CONSONANT: Readonly<Record<Consonant, string>> = {
  P: "p",
  B: "b",
  T: "t",
  D: "d",
  K: "k",
  G: "g",
  X: "x",
  GH: "gh",
  F: "f",
  V: "v",
  S: "s",
  Z: "z",
  SH: "sh",
  ZH: "zh",
  CH: "ch",
  JH: "j",
  M: "m",
  N: "n",
  NG: "ng",
  L: "l",
  R: "r",
  Y: "y",
  H: "h",
  TH: "th",
  DH: "dh",
};

/** The sound key of §7.2: syllables joined by `.`, consonants lower case, nuclei upper case, e.g. `pyAAr`, `zIn.dA.gII`, `str'IIt`, `mAE~`. */
export function keyOf(syllables: readonly Syllable[]): string {
  return syllables
    .map(
      (syllable) =>
        syllable.onset.map((phone) => KEY_CONSONANT[phone]).join("") +
        (syllable.stress === 1 ? STRESS_MARK : "") +
        syllable.nucleus +
        (syllable.nasal ? NASAL_MARK : "") +
        syllable.coda.map((phone) => KEY_CONSONANT[phone]).join(""),
    )
    .join(SYLLABLE_MARK);
}

export function flatPhones(syllables: readonly Syllable[]): Phone[] {
  const phones: Phone[] = [];
  for (const syllable of syllables) {
    phones.push(...syllable.onset, syllable.nucleus, ...syllable.coda);
  }
  return phones;
}

export function syllable(
  onset: readonly Consonant[],
  nucleus: Vowel,
  coda: readonly Consonant[] = [],
  options: { readonly stress?: 0 | 1; readonly nasal?: boolean } = {},
): Syllable {
  return { onset, nucleus, coda, stress: options.stress ?? 0, nasal: options.nasal ?? false };
}
