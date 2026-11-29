import type { MarkRole, RhymeMark } from "@barz/shared/engine";

export interface Segment {
  readonly text: string;
  readonly mark: {
    readonly slot: number | null;
    readonly role: MarkRole;
    readonly family_id: string;
  } | null;
}

// Splits a bar into plain runs and marked rhyme tails (tail_start included, tail_end excluded).
// Overlapping marks keep the first; marks past the text (an edit the analysis hasn't seen) drop.
export function barSegments(text: string, marks: readonly RhymeMark[]): Segment[] {
  const ordered = [...marks]
    .filter((mark) => mark.tail_start < mark.tail_end && mark.tail_end <= text.length)
    .sort((a, b) => a.tail_start - b.tail_start);
  const segments: Segment[] = [];
  let at = 0;
  for (const mark of ordered) {
    if (mark.tail_start < at) {
      continue;
    }
    if (mark.tail_start > at) {
      segments.push({ text: text.slice(at, mark.tail_start), mark: null });
    }
    segments.push({
      text: text.slice(mark.tail_start, mark.tail_end),
      mark: { slot: mark.slot, role: mark.role, family_id: mark.family_id },
    });
    at = mark.tail_end;
  }
  if (at < text.length) {
    segments.push({ text: text.slice(at), mark: null });
  }
  return segments;
}
