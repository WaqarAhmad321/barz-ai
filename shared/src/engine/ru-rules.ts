import type { Consonant, Syllable, Vowel } from "./phones.js";

interface ConsonantUnit {
  readonly kind: "c";
  readonly phones: readonly Consonant[];
  readonly letters: string;
}

interface VowelRun {
  readonly kind: "v";
  readonly letters: string;
}

type Unit = ConsonantUnit | VowelRun;

interface Nucleus {
  readonly kind: "n";
  readonly vowel: Vowel;
  readonly nasal: boolean;
}

interface Segment {
  readonly kind: "c";
  readonly phone: Consonant;
}

type Piece = Nucleus | Segment;

export interface RuleResult {
  readonly syllables: Syllable[];
  readonly estimated: boolean;
}

const VOWEL_LETTERS = new Set(["a", "e", "i", "o", "u"]);

const TRIGRAPHS: ReadonlyMap<string, readonly Consonant[]> = new Map([
  ["chh", ["CH"]],
  ["tch", ["CH"]],
  ["cch", ["CH"]],
  ["khw", ["X"]],
]);

const DIGRAPHS: ReadonlyMap<string, readonly Consonant[]> = new Map([
  ["kh", ["X"]],
  ["gh", ["GH"]],
  ["sh", ["SH"]],
  ["ch", ["CH"]],
  ["zh", ["ZH"]],
  ["th", ["T"]],
  ["ph", ["P"]],
  ["bh", ["B"]],
  ["dh", ["D"]],
  ["jh", ["JH"]],
  ["rh", ["R"]],
  ["ck", ["K"]],
]);

const SINGLES: ReadonlyMap<string, readonly Consonant[]> = new Map([
  ["b", ["B"]],
  ["c", ["K"]],
  ["d", ["D"]],
  ["f", ["F"]],
  ["g", ["G"]],
  ["h", ["H"]],
  ["j", ["JH"]],
  ["k", ["K"]],
  ["l", ["L"]],
  ["m", ["M"]],
  ["n", ["N"]],
  ["p", ["P"]],
  ["q", ["K"]],
  ["r", ["R"]],
  ["s", ["S"]],
  ["t", ["T"]],
  ["v", ["V"]],
  ["w", ["V"]],
  ["x", ["K", "S"]],
  ["y", ["Y"]],
  ["z", ["Z"]],
]);

const NASAL_CLOSED_LIST: ReadonlyMap<string, readonly Consonant[]> = new Map([
  ["hun", ["H"]],
  ["hoon", ["H"]],
  ["kyun", ["K", "Y"]],
  ["kyon", ["K", "Y"]],
  ["kyoon", ["K", "Y"]],
  ["yun", ["Y"]],
  ["yoon", ["Y"]],
]);

const LONG_VOWELS: ReadonlySet<Vowel> = new Set(["AA", "II", "UU", "E", "O", "AE", "AU"]);

function isVowelLetter(char: string | undefined): boolean {
  return char !== undefined && VOWEL_LETTERS.has(char);
}

function isConsonantLetter(char: string | undefined): boolean {
  return char !== undefined && /[a-z]/u.test(char) && !VOWEL_LETTERS.has(char);
}

/** Splits a lower-case word into consonant units and vowel-letter runs (R16–R26, R29). */
function segment(word: string): Unit[] {
  const units: Unit[] = [];
  let index = 0;
  while (index < word.length) {
    const char = word[index];
    if (char === undefined) break;
    if (isVowelLetter(char)) {
      let end = index;
      let letters = "";
      while (end < word.length) {
        const current = word[end];
        if (isVowelLetter(current)) {
          letters += current ?? "";
          end++;
          continue;
        }
        const after = word[end + 1];
        const last = letters.at(-1);
        if (current === "y" && (last === "a" || last === "e")) {
          if (after === "e" && end + 2 === word.length) {
            end++;
            continue;
          }
          if (after === "e" && word[end + 2] === "n" && end + 3 === word.length) {
            end++;
            continue;
          }
          if (after === undefined || isConsonantLetter(after)) {
            letters += "y";
            end++;
            continue;
          }
        }
        if (current === "y" && after === "e" && end + 2 === word.length && last !== "i") {
          end++;
          continue;
        }
        if (current === "w" && last === "a" && (after === undefined || isConsonantLetter(after))) {
          letters += "w";
          end++;
          continue;
        }
        break;
      }
      units.push({ kind: "v", letters });
      index = end;
      continue;
    }
    if (
      char === "y" &&
      index === word.length - 1 &&
      index > 0 &&
      isConsonantLetter(word[index - 1])
    ) {
      units.push({ kind: "v", letters: "y" });
      index++;
      continue;
    }
    const three = word.slice(index, index + 3);
    const trigraph = TRIGRAPHS.get(three);
    if (trigraph !== undefined) {
      units.push({ kind: "c", phones: trigraph, letters: three });
      index += 3;
      continue;
    }
    const two = word.slice(index, index + 2);
    if (two === "ng") {
      const after = word[index + 2];
      units.push({ kind: "c", phones: ["NG"], letters: "ng" });
      if (isVowelLetter(after)) units.push({ kind: "c", phones: ["G"], letters: "g" });
      index += 2;
      continue;
    }
    const digraph = DIGRAPHS.get(two);
    if (digraph !== undefined) {
      units.push({ kind: "c", phones: digraph, letters: two });
      index += 2;
      continue;
    }
    const single = SINGLES.get(char);
    if (single !== undefined) units.push({ kind: "c", phones: single, letters: char });
    index++;
  }
  return units;
}

function nucleus(vowel: Vowel, nasal = false): Nucleus {
  return { kind: "n", vowel, nasal };
}

interface RunContext {
  readonly wordFinal: boolean;
  readonly beforeHConsonant: boolean;
  readonly khwBefore: boolean;
}

/** Reads one vowel-letter run into nuclei (R1–R12): longest match first, hiatus pairs become two syllables. */
function readRun(letters: string, context: RunContext): Nucleus[] {
  if (letters === "y") return [nucleus("II")];
  if (context.beforeHConsonant && (letters === "a" || letters === "e")) return [nucleus("AE")];
  const out: Nucleus[] = [];
  let index = 0;
  while (index < letters.length) {
    const two = letters.slice(index, index + 2);
    const atRunEnd = index + 2 >= letters.length;
    if (two === "aa") out.push(nucleus("AA"));
    else if (two === "ee" || two === "ii") out.push(nucleus("II"));
    else if (two === "oo" || two === "uu") out.push(nucleus("UU"));
    else if (two === "ai" || two === "ay") out.push(nucleus("AE"));
    else if (two === "au" || two === "aw") out.push(nucleus("AU"));
    else if (two === "ei" || two === "ey") out.push(nucleus("E"));
    else if (two === "ie" && atRunEnd && context.wordFinal) out.push(nucleus("II"));
    else if (two === "ou") out.push(nucleus("O"));
    else if (two === "ae" && !(atRunEnd && context.wordFinal)) out.push(nucleus("AE"));
    else {
      const char = letters[index];
      const isLast = index === letters.length - 1;
      const finalLetter = isLast && context.wordFinal;
      const next = letters[index + 1];
      if (char === "a") {
        const long = finalLetter || next === "o" || (index === 0 && context.khwBefore);
        out.push(nucleus(long ? "AA" : "A"));
      } else if (char === "i") out.push(nucleus(finalLetter ? "II" : "I"));
      else if (char === "u") out.push(nucleus(finalLetter ? "UU" : "U"));
      else if (char === "e") out.push(nucleus("E"));
      else if (char === "o") out.push(nucleus("O"));
      else if (char === "y") out.push(nucleus("II"));
      index++;
      continue;
    }
    index += 2;
  }
  return out;
}

function isH(unit: Unit | undefined): boolean {
  return unit?.kind === "c" && unit.letters === "h";
}

function isConsonantUnit(unit: Unit | undefined): unit is ConsonantUnit {
  return unit?.kind === "c";
}

function shortVowelLetter(letters: string): boolean {
  return letters === "a" || letters === "e";
}

/** Turns units into a flat list of consonants and nuclei, applying the contextual rules (R8, R13–R15, R27). */
function interpret(word: string, units: readonly Unit[]): Piece[] {
  const pieces: Piece[] = [];
  const last = units.length - 1;
  for (let index = 0; index <= last; index++) {
    const unit = units[index];
    if (unit === undefined) continue;
    if (unit.kind === "c") {
      const isFinalH = unit.letters === "h" && index === last && units[index - 1]?.kind === "v";
      if (isFinalH) {
        const previousRun = units[index - 1];
        const previous = pieces.at(-1);
        if (previousRun?.kind === "v" && previous?.kind === "n") {
          if (previousRun.letters === "a") pieces[pieces.length - 1] = nucleus("AA");
          else if (previousRun.letters.length > 1) pieces.push({ kind: "c", phone: "H" });
        }
        continue;
      }
      for (const phone of unit.phones) pieces.push({ kind: "c", phone });
      continue;
    }
    const next = units[index + 1];
    const afterNext = units[index + 2];
    const wordFinal = index === last;
    const beforeHConsonant =
      isH(next) &&
      (isConsonantUnit(afterNext) ||
        (afterNext?.kind === "v" &&
          shortVowelLetter(afterNext.letters) &&
          isConsonantUnit(units[index + 3]) &&
          index + 3 === last));
    const previous = units[index - 1];
    const khwBefore = previous?.kind === "c" && previous.letters === "khw";
    const read = readRun(unit.letters, { wordFinal, beforeHConsonant, khwBefore });
    const twoBack = units[index - 2];
    const isShaharSecondVowel =
      isH(previous) &&
      shortVowelLetter(unit.letters) &&
      index + 1 === last &&
      isConsonantUnit(units[last]) &&
      twoBack?.kind === "v" &&
      shortVowelLetter(twoBack.letters);
    if (isShaharSecondVowel) {
      pieces.push(nucleus("A"));
      continue;
    }
    pieces.push(...read);
  }
  applyFinalNasal(word, units, pieces);
  return pieces;
}

function countNuclei(pieces: readonly Piece[]): number {
  return pieces.filter((piece) => piece.kind === "n").length;
}

/** R13–R15: a final `n` after certain vowels is a nasal vowel, not a consonant; a long vowel + `n` + consonant nasalises too. */
function applyFinalNasal(word: string, units: readonly Unit[], pieces: Piece[]): void {
  const last = units.length - 1;
  const finalUnit = units[last];
  const run = units[last - 1];
  if (finalUnit?.kind === "c" && finalUnit.letters === "n" && run?.kind === "v") {
    const vowelPiece = pieces.at(-2);
    if (vowelPiece?.kind !== "n") return;
    const syllableCount = countNuclei(pieces);
    const beforeRun = units[last - 2];
    const letters = run.letters;
    const closed = NASAL_CLOSED_LIST.has(word);
    const nasal =
      closed ||
      letters === "ai" ||
      letters === "ay" ||
      letters === "ei" ||
      letters === "ey" ||
      (letters.endsWith("e") && letters !== "ee" && syllableCount >= 2) ||
      (letters.endsWith("o") && letters !== "oo" && syllableCount >= 2) ||
      (letters === "i" && isH(beforeRun));
    if (!nasal) return;
    const vowel: Vowel = closed ? "UU" : letters === "i" ? "II" : vowelPiece.vowel;
    pieces.splice(pieces.length - 2, 2, nucleus(vowel, true));
    return;
  }
  const consonant = units[last];
  const nasalN = units[last - 1];
  const longRun = units[last - 2];
  if (
    consonant?.kind === "c" &&
    nasalN?.kind === "c" &&
    nasalN.letters === "n" &&
    longRun?.kind === "v" &&
    consonant.letters !== "n"
  ) {
    const finalPhones = consonant.phones.length;
    const nucleusIndex = pieces.length - finalPhones - 2;
    const vowelPiece = pieces[nucleusIndex];
    if (vowelPiece?.kind === "n" && LONG_VOWELS.has(vowelPiece.vowel)) {
      pieces.splice(nucleusIndex, 2, nucleus(vowelPiece.vowel, true));
    }
  }
}

/** R30: no vowel letter at all, so a schwa is guessed between consonant pairs and the result is estimated. */
function estimateVowelless(units: readonly Unit[]): Piece[] {
  const pieces: Piece[] = [];
  const consonants = units.filter(isConsonantUnit);
  consonants.forEach((unit, index) => {
    for (const phone of unit.phones) pieces.push({ kind: "c", phone });
    const isPairEnd = index % 2 === 0;
    const hasNext = index + 1 < consonants.length;
    if (isPairEnd && (hasNext || consonants.length === 1)) pieces.push(nucleus("A"));
  });
  return pieces;
}

/** Groups pieces into syllables: one consonant before a vowel is its onset, the rest close the syllable before; a word-final geminate counts once (R26). */
export function syllabifyPieces(pieces: readonly Piece[]): Syllable[] {
  const syllables: Syllable[] = [];
  let pending: Consonant[] = [];
  for (const piece of pieces) {
    if (piece.kind === "c") {
      pending.push(piece.phone);
      continue;
    }
    const previous = syllables.at(-1);
    let onset = pending;
    if (previous !== undefined && pending.length > 1) {
      syllables[syllables.length - 1] = {
        ...previous,
        coda: [...previous.coda, ...pending.slice(0, -1)],
      };
      onset = pending.slice(-1);
    }
    syllables.push({ onset, nucleus: piece.vowel, coda: [], stress: 0, nasal: piece.nasal });
    pending = [];
  }
  const last = syllables.at(-1);
  if (last !== undefined && pending.length > 0) {
    const coda = [...last.coda, ...pending];
    while (coda.length >= 2 && coda.at(-1) === coda.at(-2)) coda.pop();
    syllables[syllables.length - 1] = { ...last, coda };
  }
  return syllables;
}

/** Roman Urdu spelling to sound by the R-table of §7.1, used only when no lookup knows the word. */
export function romanUrduRules(word: string): RuleResult {
  const letters = word.toLowerCase().replace(/[^a-z]/gu, "");
  if (letters.length === 0) return { syllables: [], estimated: true };
  const units = segment(letters);
  const hasVowel = units.some((unit) => unit.kind === "v");
  if (!hasVowel) {
    return { syllables: syllabifyPieces(estimateVowelless(units)), estimated: true };
  }
  return { syllables: syllabifyPieces(interpret(letters, units)), estimated: false };
}

const RESPELL_VOWELS: readonly (readonly [string, Vowel])[] = [
  ["aa", "AA"],
  ["ee", "II"],
  ["ii", "II"],
  ["oo", "UU"],
  ["uu", "UU"],
  ["ai", "AE"],
  ["au", "AU"],
  ["a", "A"],
  ["i", "I"],
  ["u", "U"],
  ["e", "E"],
  ["o", "O"],
];

function readConsonants(text: string): Consonant[] | null {
  const out: Consonant[] = [];
  let index = 0;
  while (index < text.length) {
    const three = TRIGRAPHS.get(text.slice(index, index + 3));
    if (three !== undefined) {
      out.push(...three);
      index += 3;
      continue;
    }
    const pair = text.slice(index, index + 2);
    if (pair === "ng") {
      out.push("NG");
      index += 2;
      continue;
    }
    const two = DIGRAPHS.get(pair);
    if (two !== undefined) {
      out.push(...two);
      index += 2;
      continue;
    }
    const one = SINGLES.get(text[index] ?? "");
    if (one === undefined) return null;
    out.push(...one);
    index++;
  }
  return out;
}

/** Reads a curated respelling such as `bhaa.ee` or `ka.haa~`: exact vowels, `.` between syllables, `~` for nasal. Returns null when malformed. */
export function readRespelling(respelling: string): Syllable[] | null {
  const syllables: Syllable[] = [];
  for (const part of respelling.split(".")) {
    const match = /^([^aeiou~]*)([aeiou]+)(~?)([^aeiou~]*)$/u.exec(part);
    if (match === null) return null;
    const [, onsetText = "", vowelText = "", nasalMark = "", codaText = ""] = match;
    const vowel = RESPELL_VOWELS.find(([letters]) => letters === vowelText)?.[1];
    if (vowel === undefined) return null;
    const onset = readConsonants(onsetText);
    const coda = readConsonants(codaText);
    if (onset === null || coda === null) return null;
    syllables.push({ onset, nucleus: vowel, coda, stress: 0, nasal: nasalMark === "~" });
  }
  return syllables;
}
