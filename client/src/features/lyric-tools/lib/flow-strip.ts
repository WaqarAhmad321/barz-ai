import type { LyricsAnalysis } from "@barz/shared/engine";

export interface StripBar {
  readonly id: string;
  readonly number: number;
  readonly syllables: number;
  readonly slot: number | null;
}

export interface FlowStrip {
  readonly bars: readonly StripBar[];
  // One group of scheme letters per written section, "-" for a bar that rhymes with nothing.
  readonly scheme: readonly string[];
  readonly min_syllables: number;
  readonly max_syllables: number;
}

const NO_LETTER = "-";

// The strip under the Write heading: a column per written bar, as tall as its syllables, and
// the rhyme scheme section by section.
export function flowStrip(analysis: LyricsAnalysis): FlowStrip {
  const bars: StripBar[] = [];
  const scheme: string[] = [];
  for (const section of analysis.sections) {
    const written = section.bars.filter((bar) => bar.text.trim() !== "");
    if (written.length === 0) {
      continue;
    }
    scheme.push(written.map((bar) => bar.letter ?? NO_LETTER).join(""));
    for (const bar of written) {
      const family = bar.end?.family_id ?? null;
      bars.push({
        id: bar.id,
        number: bar.number,
        syllables: bar.syllables.count,
        slot: family === null ? null : (analysis.slots[family] ?? null),
      });
    }
  }
  const counts = bars.map((bar) => bar.syllables);
  return {
    bars,
    scheme,
    min_syllables: counts.length === 0 ? 0 : Math.min(...counts),
    max_syllables: counts.length === 0 ? 0 : Math.max(...counts),
  };
}
