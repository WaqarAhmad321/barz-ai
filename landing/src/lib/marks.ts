export const RHYME_SLOT_COUNT = 10;

export interface RhymeMark {
  start: number;
  end: number;
  slot: number;
  internal: boolean;
}

export interface MarkedBar {
  text: string;
  marks: readonly RhymeMark[];
  syllables: number;
  rhymingWords: readonly string[];
}

export type TempoClass = "relaxed" | "steady" | "quick" | "crowded";

export interface AnalyzedBar extends MarkedBar {
  number: number;
  pace: { perBeat: number; tempo: TempoClass } | null;
}

export interface Segment {
  text: string;
  mark: RhymeMark | null;
}

export function markKey(mark: RhymeMark): string {
  return `${mark.start}-${mark.end}-${mark.slot}`;
}

export function slotClass(slot: number): string {
  const wrapped = ((slot - 1) % RHYME_SLOT_COUNT) + 1;
  return `rhyme-slot-${wrapped}`;
}

export function segmentText(text: string, marks: readonly RhymeMark[]): Segment[] {
  const ordered = [...marks]
    .filter((mark) => mark.start >= 0 && mark.end <= text.length && mark.end > mark.start)
    .sort((a, b) => a.start - b.start);
  const segments: Segment[] = [];
  let cursor = 0;
  for (const mark of ordered) {
    if (mark.start < cursor) continue;
    if (mark.start > cursor) segments.push({ text: text.slice(cursor, mark.start), mark: null });
    segments.push({ text: text.slice(mark.start, mark.end), mark });
    cursor = mark.end;
  }
  if (cursor < text.length) segments.push({ text: text.slice(cursor), mark: null });
  return segments;
}

export type FinderGroupKind = "perfect" | "close" | "long";

export interface MarkedWord {
  text: string;
  marks: readonly RhymeMark[];
}

export interface FinderGroup {
  kind: FinderGroupKind;
  words: readonly MarkedWord[];
}
