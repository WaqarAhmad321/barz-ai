import type { Engine, Family, FinderOptions, LyricsAnalysis } from "@barz/shared/engine";
import type { AnalyzedBar, FinderGroup, FinderGroupKind, MarkedWord, RhymeMark } from "./marks";
import { RHYME_SLOT_COUNT } from "./marks";

const SECTION_ID = "verse";
const FINDER_WORDS_PER_GROUP = 5;

function draftOf(bars: readonly string[]) {
  return {
    sections: [
      {
        id: SECTION_ID,
        type: "verse",
        bars: bars.map((text, index) => ({ id: `bar-${index}`, text })),
      },
    ],
  };
}

export function rhymeSlotForColour(colour: number): number {
  return (colour % RHYME_SLOT_COUNT) + 1;
}

function colourByFamily(analysis: LyricsAnalysis): Map<string, number> {
  return new Map(analysis.families.map((family: Family) => [family.id, family.colour]));
}

export function markedBarsOf(analysis: LyricsAnalysis): AnalyzedBar[] {
  const colours = colourByFamily(analysis);
  return analysis.sections.flatMap((section) =>
    section.bars.map((bar) => {
      const marks: RhymeMark[] = [];
      const rhymingWords: string[] = [];
      for (const mark of bar.marks) {
        const token = bar.tokens[mark.token_index];
        const colour = colours.get(mark.family_id);
        if (!token || colour === undefined) continue;
        marks.push({
          start: token.start,
          end: token.end,
          slot: rhymeSlotForColour(colour),
          internal: mark.role === "internal",
        });
        rhymingWords.push(token.text);
      }
      return {
        number: bar.number,
        text: bar.text,
        marks,
        syllables: bar.syllables.count,
        rhymingWords,
        pace: bar.pace ? { perBeat: bar.pace.per_beat, tempo: bar.pace.tempo_class } : null,
      };
    }),
  );
}

export function analyzeBars(
  engine: Engine,
  bars: readonly string[],
  bpm: number | null,
): AnalyzedBar[] {
  return markedBarsOf(engine.analyzeLyrics(draftOf(bars), { bpm }));
}

// The app's finder groups: perfect one-syllable rhymes, close rhymes, and long (three-syllable) words.
const GROUP_QUERIES: Readonly<Record<FinderGroupKind, FinderOptions>> = {
  perfect: { filter: "perfect", syllables: 1, limit: FINDER_WORDS_PER_GROUP },
  close: { filter: "slant", limit: FINDER_WORDS_PER_GROUP },
  long: { filter: "perfect", syllables: 3, limit: FINDER_WORDS_PER_GROUP },
};

const GROUP_ORDER: readonly FinderGroupKind[] = ["perfect", "close", "long"];

// A result is marked with the family the engine forms when it sits under the query as the next bar.
function markedPair(engine: Engine, query: string, word: string): [MarkedWord, MarkedWord] {
  const [first, second] = analyzeBars(engine, [query, word], null);
  const toWord = (text: string, bar: AnalyzedBar | undefined): MarkedWord => ({
    text,
    marks: bar ? bar.marks : [],
  });
  return [toWord(query, first), toWord(word, second)];
}

export interface FinderDemo {
  query: MarkedWord;
  groups: FinderGroup[];
}

export function finderDemo(engine: Engine, query: string): FinderDemo | null {
  let queryWord: MarkedWord = { text: query, marks: [] };
  const groups: FinderGroup[] = [];
  for (const kind of GROUP_ORDER) {
    const result = engine.findRhymes(query, GROUP_QUERIES[kind]);
    if (result.reason !== null) return null;
    const words: MarkedWord[] = [];
    for (const candidate of result.candidates) {
      const [marked, word] = markedPair(engine, query, candidate.text);
      if (queryWord.marks.length === 0) queryWord = marked;
      words.push(word);
    }
    if (words.length > 0) groups.push({ kind, words });
  }
  return groups.length > 0 ? { query: queryWord, groups } : null;
}
