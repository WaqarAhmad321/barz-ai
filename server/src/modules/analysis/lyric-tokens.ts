import type { Draft } from "@barz/shared";
import type { Engine, Pronunciation } from "@barz/shared/engine";

const WORDS_PER_BAR_MAX = 60;
const BARS_MAX = 600;
const PRONUNCIATIONS_MAX = 2;
const DIRECTION = /\[[^\]]*\]/gu;
const OPTIONAL = /\([^)]*\)/gu;

export interface AlignWord {
  readonly pronunciations: string[][];
  readonly optional: boolean;
}

export interface AlignBar {
  readonly ref: string;
  readonly section_ref: string;
  readonly words: AlignWord[];
}

export interface LyricTokens {
  readonly bars: AlignBar[];
  readonly written_syllables: Record<string, number>;
}

// The aligner's phone codes: the engine's, with "'" before a stressed nucleus and "~" after a
// nasal one (audio/app/analysis/align/tokens.py reads them back).
export function phoneCodes(pronunciation: Pronunciation): string[] {
  return pronunciation.syllables.flatMap((syllable) => [
    ...syllable.onset,
    `${syllable.stress === 1 ? "'" : ""}${syllable.nucleus}${syllable.nasal ? "~" : ""}`,
    ...syllable.coda,
  ]);
}

function spans(text: string, pattern: RegExp): [number, number][] {
  return [...text.matchAll(pattern)].map((match) => [match.index, match.index + match[0].length]);
}

// The pinned lyrics as the aligner reads them: directions in [brackets] removed, words in
// (parentheses) optional, numbers, Urdu script and unsoundable words as wildcards.
export function lyricTokens(
  engine: Engine,
  draft: Draft,
  sectionIndexes: readonly number[] | null,
): LyricTokens {
  const sections =
    sectionIndexes === null
      ? draft.sections
      : sectionIndexes.flatMap((index) => draft.sections[index] ?? []);
  const bars: AlignBar[] = [];
  const written: Record<string, number> = {};
  for (const section of sections) {
    for (const bar of section.bars) {
      const text = bar.text.replace(DIRECTION, (match) => " ".repeat(match.length));
      const optional = spans(text, OPTIONAL);
      const tokens = engine
        .tokenize(text)
        .filter((token) => token.kind === "word" || token.kind === "number");
      if (tokens.length === 0 || bars.length >= BARS_MAX) {
        continue;
      }
      const labels = engine.detectLanguage(tokens);
      const words = tokens.slice(0, WORDS_PER_BAR_MAX).map((token, index): AlignWord => {
        const lang = labels[index]?.lang ?? "none";
        const soundable =
          token.kind === "word" && token.script === "latin" && lang !== "none" && lang !== "ur";
        return {
          pronunciations: soundable
            ? engine
                .pronounce(token.norm, lang)
                .slice(0, PRONUNCIATIONS_MAX)
                .map(phoneCodes)
                .filter((codes) => codes.length > 0)
            : [],
          optional: optional.some(([start, end]) => token.start >= start && token.end <= end),
        };
      });
      bars.push({ ref: bar.id, section_ref: section.id, words });
      written[bar.id] = engine.syllables(text).count;
    }
  }
  return { bars, written_syllables: written };
}
