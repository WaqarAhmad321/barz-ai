import type { Draft, Take } from "@barz/shared";
import { isFilledBar, sectionBlocks } from "@/shared/studio/draft-bars";
import { sectionTitle } from "@/shared/studio/section-title";

export interface PrompterBar {
  readonly id: string;
  // The musical bar it sits on, counted from 1 as the timeline lays sections end to end.
  readonly number: number;
  readonly text: string;
}

export interface PrompterSection {
  readonly id: string;
  readonly title: string;
  readonly bars: readonly PrompterBar[];
}

// The teleprompter: the written bars with their bar numbers, under their section names.
export function prompterSections(draft: Draft): PrompterSection[] {
  const blocks = sectionBlocks(draft);
  return draft.sections.flatMap((section, index) => {
    const start = blocks[index]?.start_bar ?? 0;
    const bars = section.bars.flatMap((bar, offset) =>
      isFilledBar(bar.text) ? [{ id: bar.id, number: start + offset + 1, text: bar.text }] : [],
    );
    return bars.length === 0 ? [] : [{ id: section.id, title: sectionTitle(draft, section), bars }];
  });
}

// The section a recording starting on `barNumber` begins in, by name.
export function sectionAtBar(draft: Draft, barNumber: number): string | null {
  const index = barNumber - 1;
  const block = sectionBlocks(draft).find(
    (candidate) => index >= candidate.start_bar && index < candidate.start_bar + candidate.bars,
  );
  const section = block === undefined ? undefined : draft.sections[block.section_index];
  return section === undefined ? null : sectionTitle(draft, section);
}

// The count-in number to show (4, 3, 2, 1 for one measure), or null once the beat has started.
export function countInBeatsLeft(
  now: number,
  beatStartsAt: number,
  countInSeconds: number,
  countInBeats: number,
): number | null {
  if (countInBeats <= 0 || countInSeconds <= 0 || now >= beatStartsAt) {
    return null;
  }
  const beatLength = countInSeconds / countInBeats;
  return Math.min(countInBeats, Math.ceil((beatStartsAt - now) / beatLength));
}

export type BoothTake = Pick<Take, "role" | "status" | "is_best">;

// The booth's heading in the artist's voice (app-ui.md → Studio v2 → Headings); first match wins.
export function boothHeading(input: {
  readonly filled_bars: number;
  readonly takes: readonly BoothTake[];
  readonly start_section: string | null;
}): string {
  const kept = input.takes.filter((take) => take.status !== "failed");
  const mains = kept.filter((take) => take.role === "main");
  if (input.filled_bars === 0) {
    return "Pehle likho, phir record karo.";
  }
  if (mains.length === 0) {
    return `${input.start_section ?? "Pehla take"} record karo.`;
  }
  if (mains.length > 1 && !mains.some((take) => take.is_best)) {
    return "Sabse acha take chuno.";
  }
  if (!kept.some((take) => take.role === "double")) {
    return "Ab doubles record karo.";
  }
  if (!kept.some((take) => take.role === "adlib")) {
    return "Ad-libs daalo.";
  }
  return "Awaaz pakki. Ab mix karo.";
}
