import type { LyricsAnalysis } from "./analyze.js";
import type { EngineData } from "./data.js";
import { lookupForm } from "./normalize.js";

/** Below this confidence in a token's language, both readings of a homograph fit the bar. */
export const WORDPLAY_CONFIDENCE = 0.9;

export interface WordplayCandidate {
  readonly section_id: string;
  readonly bar_id: string;
  readonly start: number;
  readonly end: number;
  readonly word: string;
  readonly lang: string;
  readonly meanings: { readonly en: string; readonly ru: string };
}

/** Words in the artist's bars with a second meaning in another of their languages (FR-LYR-24), from the homograph pack. */
export function wordplayCandidates(
  analysis: LyricsAnalysis,
  data: EngineData | null | undefined,
): WordplayCandidate[] {
  if (data === null || data === undefined) return [];
  const out: WordplayCandidate[] = [];
  for (const section of analysis.sections) {
    for (const bar of section.bars) {
      for (const token of bar.tokens) {
        if (token.kind !== "word") continue;
        const entry = data.homographs.get(lookupForm(token.norm));
        if (entry === undefined) continue;
        if (!entry.always && token.confidence >= WORDPLAY_CONFIDENCE) continue;
        out.push({
          section_id: section.id,
          bar_id: bar.id,
          start: token.start,
          end: token.end,
          word: token.text,
          lang: token.lang,
          meanings: { en: entry.en, ru: entry.ru },
        });
      }
    }
  }
  return out;
}
