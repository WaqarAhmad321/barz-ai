import { normalizeCodePoint } from "./normalize.js";
import type { Consonant, Syllable, Vowel } from "./phones.js";

export type Script = "latin" | "urdu" | "mixed" | "none";
export type CharScript = "latin" | "urdu" | null;

const LATIN_LETTER = /\p{Script=Latin}/u;
const ARABIC_LETTER = /[ؠ-يٮ-ۓەۮۯۺ-ۿݐ-ݿ]/u;

export function charScript(normalisedChar: string): CharScript {
  if (ARABIC_LETTER.test(normalisedChar)) return "urdu";
  if (LATIN_LETTER.test(normalisedChar) && /\p{L}/u.test(normalisedChar)) return "latin";
  return null;
}

export function detectScript(text: string): Script {
  let latin = 0;
  let urdu = 0;
  for (const char of text) {
    for (const part of normalizeCodePoint(char)) {
      const script = charScript(part);
      if (script === "latin") latin++;
      else if (script === "urdu") urdu++;
    }
    if (latin > 0 && urdu > 0) return "mixed";
  }
  if (latin > 0) return "latin";
  if (urdu > 0) return "urdu";
  return "none";
}

const URDU_CONSONANTS: ReadonlyMap<string, Consonant> = new Map([
  ["ب", "B"],
  ["پ", "P"],
  ["ت", "T"],
  ["ط", "T"],
  ["ٹ", "T"],
  ["ث", "S"],
  ["س", "S"],
  ["ص", "S"],
  ["ج", "JH"],
  ["چ", "CH"],
  ["ح", "H"],
  ["ہ", "H"],
  ["ه", "H"],
  ["خ", "X"],
  ["د", "D"],
  ["ڈ", "D"],
  ["ذ", "Z"],
  ["ز", "Z"],
  ["ض", "Z"],
  ["ظ", "Z"],
  ["ر", "R"],
  ["ڑ", "R"],
  ["ژ", "ZH"],
  ["ش", "SH"],
  ["غ", "GH"],
  ["ف", "F"],
  ["ق", "K"],
  ["ک", "K"],
  ["ك", "K"],
  ["گ", "G"],
  ["ل", "L"],
  ["م", "M"],
  ["ن", "N"],
]);

const ALIF = new Set(["ا", "آ", "أ", "إ"]);
const VAO = new Set(["و", "ؤ"]);
const YE = new Set(["ی", "ي", "ئ", "ى"]);
const BARI_YE = new Set(["ے", "ۓ"]);
const DROPPED = new Set(["ھ", "ع", "ء"]);
const NOON_GHUNNA = "ں";
const ZABAR = "َ";
const ZER = "ِ";
const PESH = "ُ";

type Unit =
  | { readonly kind: "c"; readonly phone: Consonant }
  | { readonly kind: "v"; readonly vowel: Vowel; readonly nasal: boolean };

function readUnits(letters: readonly string[]): Unit[] {
  const units: Unit[] = [];
  const previousIsConsonant = (): boolean => units.at(-1)?.kind === "c";
  for (let index = 0; index < letters.length; index++) {
    const letter = letters[index] ?? "";
    const atEnd = index === letters.length - 1;
    const nextIsVowelLetter =
      index + 1 < letters.length &&
      (ALIF.has(letters[index + 1] ?? "") ||
        VAO.has(letters[index + 1] ?? "") ||
        YE.has(letters[index + 1] ?? ""));
    if (letter === ZABAR || letter === ZER || letter === PESH) {
      const vowel: Vowel = letter === ZABAR ? "A" : letter === ZER ? "I" : "U";
      units.push({ kind: "v", vowel, nasal: false });
      continue;
    }
    if (DROPPED.has(letter)) continue;
    if (letter === NOON_GHUNNA) {
      const last = units.at(-1);
      if (last?.kind === "v") units[units.length - 1] = { ...last, nasal: true };
      continue;
    }
    if (ALIF.has(letter)) {
      if (letter === "آ" || previousIsConsonant() || units.length > 0) {
        units.push({ kind: "v", vowel: "AA", nasal: false });
      } else if (!nextIsVowelLetter) {
        units.push({ kind: "v", vowel: "A", nasal: false });
      }
      continue;
    }
    if (VAO.has(letter)) {
      if (units.length === 0 || (!previousIsConsonant() && !atEnd)) {
        units.push({ kind: "c", phone: "V" });
      } else {
        units.push({ kind: "v", vowel: atEnd ? "O" : "UU", nasal: false });
      }
      continue;
    }
    if (YE.has(letter)) {
      if (units.length === 0 || (!previousIsConsonant() && !atEnd)) {
        units.push({ kind: "c", phone: "Y" });
      } else {
        units.push({ kind: "v", vowel: "II", nasal: false });
      }
      continue;
    }
    if (BARI_YE.has(letter)) {
      units.push({ kind: "v", vowel: "E", nasal: false });
      continue;
    }
    const consonant = URDU_CONSONANTS.get(letter);
    if (consonant !== undefined) units.push({ kind: "c", phone: consonant });
  }
  return units;
}

/** Urdu-script word to estimated syllables (§7.6): written long vowels are read, unwritten short vowels are guessed as `A` between consonants. */
export function urduScriptSyllables(word: string): Syllable[] {
  const letters = Array.from(word);
  const units = readUnits(letters);
  const withVowels: Unit[] = [];
  for (let index = 0; index < units.length; index++) {
    const unit = units[index];
    if (unit === undefined) continue;
    withVowels.push(unit);
    const next = units[index + 1];
    if (unit.kind !== "c" || next?.kind !== "c") continue;
    const nextIsFinal = index + 1 === units.length - 1;
    const hasVowelBefore = withVowels.some((candidate) => candidate.kind === "v");
    if (!nextIsFinal || !hasVowelBefore) withVowels.push({ kind: "v", vowel: "A", nasal: false });
  }
  if (withVowels.length === 0) return [];
  if (!withVowels.some((unit) => unit.kind === "v")) {
    withVowels.push({ kind: "v", vowel: "A", nasal: false });
  }
  const syllables: Syllable[] = [];
  let onset: Consonant[] = [];
  for (const unit of withVowels) {
    if (unit.kind === "c") {
      onset.push(unit.phone);
      continue;
    }
    const last = syllables.at(-1);
    if (last !== undefined && onset.length > 1) {
      const moved = onset.slice(0, -1);
      syllables[syllables.length - 1] = { ...last, coda: [...last.coda, ...moved] };
      onset = onset.slice(-1);
    }
    syllables.push({ onset, nucleus: unit.vowel, coda: [], stress: 0, nasal: unit.nasal });
    onset = [];
  }
  const last = syllables.at(-1);
  if (last !== undefined && onset.length > 0) {
    syllables[syllables.length - 1] = { ...last, coda: [...last.coda, ...onset] };
  }
  return syllables;
}
