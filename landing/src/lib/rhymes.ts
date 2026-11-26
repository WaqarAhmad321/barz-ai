import type { Engine, Family, FinderResult, LyricsAnalysis } from "@barz/shared/engine";
import type { AnalyzedBar, FinderGroup, FinderGroupKind, MarkedWord, RhymeMark } from "./marks";
import { RHYME_SLOT_COUNT } from "./marks";

const SECTION_ID = "verse";
const FINDER_LIMIT = 60;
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

function groupOf(candidate: FinderResult["candidates"][number]): FinderGroupKind | null {
  if (candidate.kind === "perfect") return candidate.syllables >= 2 ? "long" : "perfect";
  if (candidate.kind === "slant" || candidate.kind === "assonance") return "close";
  return null;
}

function wholeWord(text: string, slot: number): MarkedWord {
  return { text, marks: [{ start: 0, end: text.length, slot, internal: false }] };
}

export interface FinderDemo {
  query: MarkedWord;
  groups: FinderGroup[];
}

// The finder's colour is the family the engine forms for the query and its best result.
export function finderDemo(engine: Engine, query: string): FinderDemo | null {
  const result = engine.findRhymes(query, { limit: FINDER_LIMIT });
  const best = result.candidates[0];
  if (result.reason !== null || !best) return null;
  const family = engine.analyzeLyrics(draftOf([query, best.text])).families[0];
  if (!family) return null;
  const slot = rhymeSlotForColour(family.colour);

  const kinds: FinderGroupKind[] = ["perfect", "close", "long"];
  const groups = kinds.map((kind) => ({
    kind,
    words: result.candidates
      .filter((candidate) => groupOf(candidate) === kind)
      .slice(0, FINDER_WORDS_PER_GROUP)
      .map((candidate) => wholeWord(candidate.text, slot)),
  }));
  if (groups.some((group) => group.words.length === 0)) return null;
  return { query: wholeWord(query, slot), groups };
}
