import { NORMALISED_APOSTROPHE, collapseRepeats, normalizeCodePoint } from "./normalize.js";
import { charScript, type CharScript } from "./script.js";

export type TokenKind = "word" | "number" | "emoji" | "tag" | "punct";

export interface Token {
  readonly text: string;
  readonly norm: string;
  readonly start: number;
  readonly end: number;
  readonly kind: TokenKind;
  readonly izafat: boolean;
  readonly script: "latin" | "urdu" | "none";
  readonly capitalised: boolean;
}

interface NormChar {
  readonly char: string;
  readonly start: number;
  readonly end: number;
  readonly upper: boolean;
}

const DIGIT = /[\p{Nd}]/u;
const PICTOGRAPH = /[\p{Extended_Pictographic}\p{Regional_Indicator}\u{1F3FB}-\u{1F3FF}]/u;
const EMOJI_JOINERS: ReadonlySet<string> = new Set(["\u200D", "\uFE0F", "\u20E3"]);
const SPACE = /\s/u;

function isPictograph(char: string): boolean {
  return EMOJI_JOINERS.has(char) || PICTOGRAPH.test(char);
}
const NUMBER_JOINER = new Set([",", ".", ":", "/"]);
const IZAFAT_VOWEL = "e";

function normaliseWithOffsets(text: string): NormChar[] {
  const chars: NormChar[] = [];
  let offset = 0;
  for (const original of text) {
    const end = offset + original.length;
    if (isPictograph(original)) {
      chars.push({ char: original, start: offset, end, upper: false });
    } else {
      const upper = original !== original.toLowerCase();
      for (const part of normalizeCodePoint(original)) {
        chars.push({ char: part, start: offset, end, upper });
      }
    }
    offset = end;
  }
  return chars;
}

function isLetter(char: string): CharScript {
  return charScript(char);
}

function isUrduMark(char: string): boolean {
  return /[ً-ٰٟۖ-ۭ]/u.test(char);
}

function readRun(chars: readonly NormChar[], from: number, script: "latin" | "urdu"): number {
  let index = from;
  while (index < chars.length) {
    const char = chars[index]?.char ?? "";
    if (isLetter(char) === script || (script === "urdu" && isUrduMark(char))) {
      index++;
      continue;
    }
    if (
      char === NORMALISED_APOSTROPHE &&
      script === "latin" &&
      isLetter(chars[index + 1]?.char ?? "") === "latin" &&
      index > from
    ) {
      index++;
      continue;
    }
    break;
  }
  return index;
}

function sliceText(text: string, chars: readonly NormChar[], from: number, to: number): string {
  const first = chars[from];
  const last = chars[to - 1];
  if (first === undefined || last === undefined) return "";
  return text.slice(first.start, last.end);
}

function joined(chars: readonly NormChar[], from: number, to: number): string {
  let out = "";
  for (let index = from; index < to; index++) out += chars[index]?.char ?? "";
  return out;
}

/** Splits a bar into tokens with offsets into the original text (FR-LYR-02). */
export function tokenize(bar: string): Token[] {
  const chars = normaliseWithOffsets(bar);
  const tokens: Token[] = [];
  let index = 0;
  const push = (
    from: number,
    to: number,
    kind: TokenKind,
    norm: string,
    izafat = false,
    script: Token["script"] = "none",
  ): void => {
    const first = chars[from];
    const last = chars[to - 1];
    if (first === undefined || last === undefined) return;
    tokens.push({
      text: sliceText(bar, chars, from, to),
      norm,
      start: first.start,
      end: last.end,
      kind,
      izafat,
      script,
      capitalised: first.upper,
    });
  };
  while (index < chars.length) {
    const char = chars[index]?.char ?? "";
    if (SPACE.test(char)) {
      index++;
      continue;
    }
    const script = isLetter(char);
    if (script !== null) {
      const end = readRun(chars, index, script);
      let norm = collapseRepeats(joined(chars, index, end));
      let stop = end;
      let izafat = false;
      if (
        script === "latin" &&
        chars[end]?.char === "-" &&
        chars[end + 1]?.char === IZAFAT_VOWEL &&
        isLetter(chars[end + 2]?.char ?? "") !== "latin"
      ) {
        izafat = true;
        norm = `${norm}-${IZAFAT_VOWEL}`;
        stop = end + 2;
      }
      push(index, stop, "word", norm, izafat, script);
      index = stop;
      continue;
    }
    if (DIGIT.test(char)) {
      let end = index + 1;
      while (end < chars.length) {
        const next = chars[end]?.char ?? "";
        if (DIGIT.test(next)) end++;
        else if (NUMBER_JOINER.has(next) && DIGIT.test(chars[end + 1]?.char ?? "")) end += 2;
        else break;
      }
      push(index, end, "number", joined(chars, index, end));
      index = end;
      continue;
    }
    if ((char === "#" || char === "@") && isLetter(chars[index + 1]?.char ?? "") !== null) {
      let end = index + 1;
      while (end < chars.length) {
        const next = chars[end]?.char ?? "";
        if (isLetter(next) !== null || DIGIT.test(next) || next === "_") end++;
        else break;
      }
      push(index, end, "tag", joined(chars, index, end));
      index = end;
      continue;
    }
    if (isPictograph(char)) {
      let end = index + 1;
      while (end < chars.length && isPictograph(chars[end]?.char ?? "")) end++;
      push(index, end, "emoji", joined(chars, index, end));
      index = end;
      continue;
    }
    push(index, index + 1, "punct", char);
    index++;
  }
  return tokens;
}

export function wordTokens(tokens: readonly Token[]): Token[] {
  return tokens.filter((token) => token.kind === "word");
}
