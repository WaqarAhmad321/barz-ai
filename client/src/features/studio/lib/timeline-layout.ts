import type { Draft, Take, TakeRole } from "@barz/shared";
import { DEFAULT_BEATS_PER_BAR, secondsPerBeat } from "@/shared/audio/musical-time";

const MS_PER_SECOND = 1000;
const NON_SPACE = /\S/u;
// Without a BPM the ruler counts seconds at this scale.
export const SECONDS_SCALE_PX = 10;
export const MIN_DOCK_PX = 160;
export const DEFAULT_DOCK_PX = 300;
export const MAX_DOCK_SHARE = 0.6;
export const DOCK_STEP_PX = 24;

export interface SectionBlock {
  readonly id: string;
  readonly section_index: number;
  // 0-based bar the section starts on, counting every earlier section's bars end to end.
  readonly start_bar: number;
  readonly bars: number;
  readonly written: boolean;
}

// The draft's sections laid end to end from bar 1: no arrangement exists yet, so a lyric bar is
// one musical bar. An empty section still takes one bar so it can be seen.
export function sectionBlocks(draft: Draft): SectionBlock[] {
  let start = 0;
  return draft.sections.map((section, index) => {
    const bars = Math.max(1, section.bars.length);
    const block = {
      id: section.id,
      section_index: index,
      start_bar: start,
      bars,
      written: section.bars.some((bar) => NON_SPACE.test(bar.text)),
    };
    start += bars;
    return block;
  });
}

export function barSeconds(bpm: number): number {
  return secondsPerBeat(bpm) * DEFAULT_BEATS_PER_BAR;
}

export function pixelsPerSecond(bpm: number | null, pixelsPerBar: number): number {
  return bpm === null || bpm <= 0 ? SECONDS_SCALE_PX : pixelsPerBar / barSeconds(bpm);
}

export interface TakeClip {
  readonly id: string;
  readonly name: string;
  readonly peaks_id: string;
  readonly start_seconds: number;
  readonly duration_seconds: number;
}

export type TakeLanes = Readonly<Record<TakeRole, readonly TakeClip[]>>;

// Ready takes with peaks, by role, placed at their beat time; the earliest first.
export function takeLanes(takes: readonly Take[]): TakeLanes {
  const lanes: Record<TakeRole, TakeClip[]> = { main: [], double: [], adlib: [] };
  for (const take of takes) {
    const peaks = take.files.peaks_id;
    if (take.status !== "ready" || peaks === null || take.duration_ms === null) {
      continue;
    }
    lanes[take.role].push({
      id: take.id,
      name: take.name,
      peaks_id: peaks,
      start_seconds: Math.max(0, take.offset_ms / MS_PER_SECOND),
      duration_seconds: take.duration_ms / MS_PER_SECOND,
    });
  }
  for (const lane of Object.values(lanes)) {
    lane.sort((a, b) => a.start_seconds - b.start_seconds);
  }
  return lanes;
}

// The timeline is as long as the longest thing on it.
export function timelineSeconds(parts: {
  beat_seconds: number;
  section_bars: number;
  bpm: number | null;
  lanes: TakeLanes;
}): number {
  const sections = parts.bpm === null ? 0 : parts.section_bars * barSeconds(parts.bpm);
  const takes = Object.values(parts.lanes)
    .flat()
    .map((clip) => clip.start_seconds + clip.duration_seconds);
  return Math.max(parts.beat_seconds, sections, ...takes, 0);
}

export function clampDockHeight(heightPx: number, windowHeightPx: number): number {
  const max = Math.max(MIN_DOCK_PX, Math.floor(windowHeightPx * MAX_DOCK_SHARE));
  return Math.min(max, Math.max(MIN_DOCK_PX, Math.round(heightPx)));
}
