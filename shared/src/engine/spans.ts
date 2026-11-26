import { normalizeCodePoint } from "./normalize.js";

const VOWEL_LETTERS = new Set(["a", "e", "i", "o", "u"]);
const SILENT_AFTER_E = /^[sd]?$/u;

interface Group {
  readonly start: number;
  readonly end: number;
  readonly letters: string;
}

function vowelGroups(text: string): Group[] {
  const groups: Group[] = [];
  let offset = 0;
  let open: { start: number; letters: string } | null = null;
  const chars = Array.from(text);
  for (const [index, char] of chars.entries()) {
    const letter = normalizeCodePoint(char);
    const next = normalizeCodePoint(chars[index + 1] ?? "");
    const isVowel =
      VOWEL_LETTERS.has(letter) || (letter === "y" && index > 0 && !VOWEL_LETTERS.has(next));
    if (isVowel) {
      open ??= { start: offset, letters: "" };
      open.letters += letter;
    } else if (open !== null) {
      groups.push({ start: open.start, end: offset, letters: open.letters });
      open = null;
    }
    offset += char.length;
  }
  if (open !== null) groups.push({ start: open.start, end: offset, letters: open.letters });
  return groups;
}

/** Where the rhyming part of a written word starts and ends (relative to the word): from the vowel letters of the first chained syllable to the end, skipping a silent final `e`, `es` or `ed`. An estimate from the spelling; vowel pairs written as one group (`koi`) mark both letters. */
export function tailSpan(
  text: string,
  syllableCount: number,
  chain: number,
): { start: number; end: number } {
  const groups = vowelGroups(text);
  while (groups.length > Math.max(1, syllableCount)) {
    const last = groups.at(-1);
    if (last?.letters !== "e" || !SILENT_AFTER_E.test(text.slice(last.end).toLowerCase())) break;
    groups.pop();
  }
  const first = groups[groups.length - Math.max(1, chain)];
  return { start: first === undefined ? 0 : first.start, end: text.length };
}
