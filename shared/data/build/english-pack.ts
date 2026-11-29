import { englishLetterToSound } from "../../src/engine/en-g2p.js";
import { fromArpabet, stressFirstSyllable, syllabifyEnglish } from "../../src/engine/english.js";
import { encodeSyllables } from "../../src/engine/phones.js";

export const ENGLISH_WORDS_MAX = 30_000;
const PRONUNCIATIONS_MAX = 2;
const WORD = /^[a-z][a-z']*$/u;

export interface EnglishWord {
  readonly word: string;
  readonly count: number;
  readonly codes: readonly string[];
}

export function parseCmudict(text: string): Map<string, string[]> {
  const out = new Map<string, string[]>();
  for (const raw of text.split("\n")) {
    const line = raw.split("#")[0]?.trim() ?? "";
    if (line.length === 0) continue;
    const space = line.indexOf(" ");
    if (space < 0) continue;
    const word = line.slice(0, space).replace(/\(\d+\)$/u, "");
    const pron = line.slice(space + 1).trim();
    const list = out.get(word) ?? [];
    list.push(pron);
    out.set(word, list);
  }
  return out;
}

export function parseFrequencies(text: string): { word: string; count: number }[] {
  return text
    .split("\n")
    .map((line) => line.trim().split(" "))
    .filter((parts): parts is [string, string] => parts.length === 2)
    .map(([word, count]) => ({ word, count: Number(count) }))
    .filter((entry) => Number.isFinite(entry.count));
}

function lastSyllable(code: string): string {
  return code.split(".").at(-1) ?? "";
}

/** CMU words in subtitle-frequency order, each with up to two pronunciations in the pack code; a second one is kept only when its rhyming end differs, and none is written when letter-to-sound already gives the CMU reading. */
export function buildEnglishPack(cmu: ReadonlyMap<string, readonly string[]>, frequencies: readonly { word: string; count: number }[]): EnglishWord[] {
  const out: EnglishWord[] = [];
  const seen = new Set<string>();
  for (const { word, count } of frequencies) {
    if (out.length >= ENGLISH_WORDS_MAX) break;
    if (!WORD.test(word) || seen.has(word)) continue;
    const prons = cmu.get(word);
    if (prons === undefined) continue;
    const codes: string[] = [];
    for (const pron of prons) {
      const phones = fromArpabet(pron);
      if (phones === null) continue;
      const code = encodeSyllables(syllabifyEnglish(phones));
      if (code.length === 0) continue;
      if (codes.length > 0 && codes.some((kept) => kept === code || lastSyllable(kept) === lastSyllable(code))) continue;
      codes.push(code);
      if (codes.length >= PRONUNCIATIONS_MAX) break;
    }
    if (codes.length === 0) continue;
    seen.add(word);
    const byRules = encodeSyllables(syllabifyEnglish(stressFirstSyllable(englishLetterToSound(word.replace(/'/gu, "")))));
    out.push({ word, count, codes: codes.length === 1 && codes[0] === byRules ? [] : codes });
  }
  return out;
}
