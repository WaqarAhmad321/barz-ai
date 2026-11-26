import type { Consonant, Syllable, Vowel } from "./phones.js";

const VOWEL_TEXT: Readonly<Record<Vowel, string>> = {
  I: "i",
  II: "ee",
  U: "u",
  UU: "oo",
  E: "e",
  AE: "ai",
  A: "a",
  AA: "aa",
  O: "o",
  AU: "au",
  AY: "ai",
  AW: "ow",
  OY: "oy",
};

const CONSONANT_TEXT: Readonly<Record<Consonant, string>> = {
  P: "p",
  B: "b",
  T: "t",
  D: "d",
  K: "k",
  G: "g",
  X: "kh",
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

function rhymePart(syllable: Syllable): string {
  return (
    VOWEL_TEXT[syllable.nucleus] + syllable.coda.map((phone) => CONSONANT_TEXT[phone]).join("")
  );
}

function whole(syllable: Syllable): string {
  return syllable.onset.map((phone) => CONSONANT_TEXT[phone]).join("") + rhymePart(syllable);
}

/** The rhyming tail in plain letters, e.g. `eet`, `in.da.gee`: the first chained syllable without its onset. */
export function readableTail(syllables: readonly Syllable[], chain: number): string {
  const tail = syllables.slice(-Math.max(1, chain));
  return tail
    .map((syllable, index) => (index === 0 ? rhymePart(syllable) : whole(syllable)))
    .join(".");
}

export function readableSyllables(syllables: readonly Syllable[]): string {
  return syllables.map(whole).join("·");
}
