import type { Engine, FinderOptions, LyricsAnalysis } from "@barz/shared/engine";
import type { AnalyzedBar, FinderGroup, FinderGroupKind, MarkedWord, RhymeMark } from "./marks";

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

export function markedBarsOf(analysis: LyricsAnalysis): AnalyzedBar[] {
  return analysis.sections.flatMap((section) =>
    section.bars.map((bar) => {
      const marks: RhymeMark[] = [];
      const rhymingWords: string[] = [];
      for (const mark of bar.marks) {
        const token = bar.tokens[mark.token_index];
        // The engine's colour slot (0–9, stable per vowel sound) becomes the landing's 1-based
        // slot; only the rhyming tail is marked, as in the app, and uncoloured families aren't.
        if (!token || mark.slot === null) continue;
        marks.push({
          start: mark.tail_start,
          end: mark.tail_end,
          slot: mark.slot + 1,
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

// The finder groups: "Pakki" perfect rhymes of one or two syllables, "Kareeb" close rhymes, and
// "Lambi" perfect rhymes of three or more. The engine filters by one syllable count at a time, so
// both perfect groups come from one query split by length.
const PERFECT_POOL = 40;
const LONG_FROM_SYLLABLES = 3;
const GROUP_QUERIES: Readonly<Record<FinderGroupKind, FinderOptions>> = {
  perfect: { filter: "perfect", syllables: "any", limit: PERFECT_POOL },
  close: { filter: "slant", limit: FINDER_WORDS_PER_GROUP },
  long: { filter: "perfect", syllables: "any", limit: PERFECT_POOL },
};
const GROUP_FITS: Readonly<Record<FinderGroupKind, (syllables: number) => boolean>> = {
  perfect: (syllables) => syllables < LONG_FROM_SYLLABLES,
  close: () => true,
  long: (syllables) => syllables >= LONG_FROM_SYLLABLES,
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
    const fitting = result.candidates
      .filter((candidate) => GROUP_FITS[kind](candidate.syllables))
      .slice(0, FINDER_WORDS_PER_GROUP);
    for (const candidate of fitting) {
      const [marked, word] = markedPair(engine, query, candidate.text);
      if (queryWord.marks.length === 0) queryWord = marked;
      words.push(word);
    }
    if (words.length > 0) groups.push({ kind, words });
  }
  return groups.length > 0 ? { query: queryWord, groups } : null;
}
