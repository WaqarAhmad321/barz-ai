import type { Draft } from "@barz/shared";
import { DEFAULT_BEATS_PER_BAR, secondsPerBeat } from "@/shared/audio/musical-time";

const NON_SPACE = /\S/u;

// A filled bar has at least one non-space character, as the server's draft_stats counts it.
export function isFilledBar(text: string): boolean {
  return NON_SPACE.test(text);
}

export function filledBarCount(draft: Draft): number {
  return draft.sections.reduce(
    (count, section) => count + section.bars.filter((bar) => isFilledBar(bar.text)).length,
    0,
  );
}

export interface SectionBlock {
  readonly id: string;
  readonly section_index: number;
  // 0-based bar the section starts on, counting every earlier section's bars end to end.
  readonly start_bar: number;
  readonly bars: number;
  readonly written: boolean;
}

// The draft's sections laid end to end from bar 1: no arrangement exists yet, so a lyric bar is
// one musical bar. An empty section still takes one bar so it can be seen. The timeline and the
// lyric page's bar numbers both place bars with this.
export function sectionBlocks(draft: Draft): SectionBlock[] {
  let start = 0;
  return draft.sections.map((section, index) => {
    const bars = Math.max(1, section.bars.length);
    const block = {
      id: section.id,
      section_index: index,
      start_bar: start,
      bars,
      written: section.bars.some((bar) => isFilledBar(bar.text)),
    };
    start += bars;
    return block;
  });
}

export function barSeconds(bpm: number): number {
  return secondsPerBeat(bpm) * DEFAULT_BEATS_PER_BAR;
}

function validBpm(bpm: number | null): bpm is number {
  return bpm !== null && Number.isFinite(bpm) && bpm > 0;
}

// Where a lyric bar starts on the beat, or null without a BPM or for a bar not in the draft.
export function barStartSeconds(draft: Draft, barId: string, bpm: number | null): number | null {
  if (!validBpm(bpm)) {
    return null;
  }
  const blocks = sectionBlocks(draft);
  for (const [index, section] of draft.sections.entries()) {
    const offset = section.bars.findIndex((bar) => bar.id === barId);
    const block = blocks[index];
    if (offset !== -1 && block !== undefined) {
      return (block.start_bar + offset) * barSeconds(bpm);
    }
  }
  return null;
}

// The lyric bar playing at a transport time; null before bar 1, past the last bar, on the
// placeholder bar of an empty section, or without a BPM.
export function barIdAtSeconds(draft: Draft, seconds: number, bpm: number | null): string | null {
  if (!validBpm(bpm) || seconds < 0) {
    return null;
  }
  const musicalBar = Math.floor(seconds / barSeconds(bpm));
  const block = sectionBlocks(draft).find(
    (candidate) =>
      musicalBar >= candidate.start_bar && musicalBar < candidate.start_bar + candidate.bars,
  );
  if (block === undefined) {
    return null;
  }
  return draft.sections[block.section_index]?.bars[musicalBar - block.start_bar]?.id ?? null;
}

export interface SectionLoop {
  readonly section_index: number;
  readonly start: number;
  readonly end: number;
}

// The loop the transport's Loop button sets: the section under the playhead, or the last one
// when the playhead is past every section; null without a BPM or sections.
export function sectionLoopAt(
  draft: Draft,
  seconds: number,
  bpm: number | null,
): SectionLoop | null {
  if (!validBpm(bpm)) {
    return null;
  }
  const blocks = sectionBlocks(draft);
  const musicalBar = Math.max(0, Math.floor(seconds / barSeconds(bpm)));
  const block =
    blocks.find(
      (candidate) =>
        musicalBar >= candidate.start_bar && musicalBar < candidate.start_bar + candidate.bars,
    ) ?? blocks.at(-1);
  if (block === undefined) {
    return null;
  }
  return {
    section_index: block.section_index,
    start: block.start_bar * barSeconds(bpm),
    end: (block.start_bar + block.bars) * barSeconds(bpm),
  };
}
