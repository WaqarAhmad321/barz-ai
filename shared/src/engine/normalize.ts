const ZERO_WIDTH_OR_BIDI =
  /[\u00AD\u061C\u180E\u200B-\u200F\u202A-\u202E\u2060-\u2064\u2066-\u2069\uFEFF]/u;
const GRAPHEME_JOINER = "\u034F";
const COMBINING_MARK = /\p{M}/u;
const ARABIC_MARK = /[ً-ٰٟۖ-ۭ]/u;

const APOSTROPHES = new Set(["'", "‘", "’", "‛", "ʼ", "ʻ", "`", "´", "′"]);

const HOMOGLYPHS: ReadonlyMap<string, string> = new Map([
  ["а", "a"],
  ["в", "b"],
  ["е", "e"],
  ["ё", "e"],
  ["к", "k"],
  ["м", "m"],
  ["н", "h"],
  ["о", "o"],
  ["р", "p"],
  ["с", "c"],
  ["т", "t"],
  ["у", "y"],
  ["х", "x"],
  ["і", "i"],
  ["ј", "j"],
  ["ѕ", "s"],
  ["ԁ", "d"],
  ["ӏ", "l"],
  ["ԛ", "q"],
  ["ԝ", "w"],
  ["α", "a"],
  ["β", "b"],
  ["ε", "e"],
  ["ι", "i"],
  ["κ", "k"],
  ["ν", "v"],
  ["ο", "o"],
  ["ρ", "p"],
  ["τ", "t"],
  ["υ", "u"],
  ["χ", "x"],
  ["ı", "i"],
]);

export const NORMALISED_APOSTROPHE = "'";
/** ASCII needs no Unicode normalisation, only lower case and the apostrophe. */
const ASCII_END = 0x80;

/** Normalises one code point of the original text: NFKC, lower case without locale, apostrophes straightened, Latin diacritics and invisible marks dropped, homoglyphs folded. */
export function normalizeCodePoint(char: string): string {
  if (char.length === 1 && char.charCodeAt(0) < ASCII_END)
    return APOSTROPHES.has(char) ? NORMALISED_APOSTROPHE : char.toLowerCase();
  if (char === GRAPHEME_JOINER || ZERO_WIDTH_OR_BIDI.test(char)) return "";
  if (APOSTROPHES.has(char)) return NORMALISED_APOSTROPHE;
  let out = "";
  for (const part of char.normalize("NFKD")) {
    if (ARABIC_MARK.test(part)) {
      out += part;
      continue;
    }
    if (COMBINING_MARK.test(part)) continue;
    out += part;
  }
  out = out.normalize("NFKC").toLowerCase();
  let folded = "";
  for (const part of out) folded += HOMOGLYPHS.get(part) ?? part;
  return folded;
}

/** Collapses a letter repeated three or more times to two, as artists stretch words for emphasis. */
export function collapseRepeats(text: string): string {
  let out = "";
  let previous = "";
  let run = 0;
  for (const char of text) {
    run = char === previous ? run + 1 : 1;
    previous = char;
    if (run <= 2) out += char;
  }
  return out;
}

export function normalizeWord(word: string): string {
  let out = "";
  for (const char of word) out += normalizeCodePoint(char);
  return collapseRepeats(out);
}

/** Letters only, for lookups and the spelling rules: apostrophes and hyphens removed. */
export function lookupForm(word: string): string {
  let out = "";
  for (const char of word) {
    if (char !== NORMALISED_APOSTROPHE && char !== "-") out += char;
  }
  return out;
}
