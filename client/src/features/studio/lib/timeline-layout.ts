import { TAKE_ROLES, type Take, type TakeRole } from "@barz/shared";
import { barSeconds, musicalBarStart, type BarClock } from "@/shared/studio/draft-bars";

const MS_PER_SECOND = 1000;
// Without a BPM the ruler counts seconds at this scale.
export const SECONDS_SCALE_PX = 10;
export const MIN_DOCK_PX = 160;
export const DEFAULT_DOCK_PX = 300;
export const MAX_DOCK_SHARE = 0.6;
export const DOCK_STEP_PX = 24;

export function pixelsPerSecond(bpm: number | null, pixelsPerBar: number): number {
  return bpm === null || bpm <= 0 ? SECONDS_SCALE_PX : pixelsPerBar / barSeconds(bpm);
}

export interface ClipSpan {
  readonly start_seconds: number;
  readonly duration_seconds: number;
}

export interface TakeClip extends ClipSpan {
  readonly id: string;
  readonly name: string;
  readonly peaks_id: string;
  readonly is_best: boolean;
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
      is_best: take.is_best,
    });
  }
  for (const lane of Object.values(lanes)) {
    lane.sort((a, b) => a.start_seconds - b.start_seconds);
  }
  return lanes;
}

export interface LaneTake {
  readonly take_id: string;
  readonly role: TakeRole;
  readonly file_id: string;
  readonly offset_seconds: number;
}

// The take each lane plays on the shell transport: its best take, else its newest ready one
// (the take a new mix would pick), so stacked takes of one verse never sound together.
export function lanePlayback(takes: readonly Take[]): LaneTake[] {
  const playable = takes.filter(
    (take): take is Take & { files: { sync_id: string } } =>
      take.status === "ready" && take.files.sync_id !== null,
  );
  return TAKE_ROLES.flatMap((role) => {
    const lane = playable
      .filter((take) => take.role === role)
      .sort(
        (a, b) => Number(b.is_best) - Number(a.is_best) || b.created_at.localeCompare(a.created_at),
      );
    const chosen = lane[0];
    return chosen === undefined
      ? []
      : [
          {
            take_id: chosen.id,
            role,
            file_id: chosen.files.sync_id,
            offset_seconds: chosen.offset_ms / MS_PER_SECOND,
          },
        ];
  });
}

// The timeline is as long as the longest thing on it.
export function timelineSeconds(parts: {
  beat_seconds: number;
  section_bars: number;
  clock: BarClock | null;
  clips: readonly ClipSpan[];
}): number {
  const sections = parts.clock === null ? 0 : musicalBarStart(parts.clock, parts.section_bars);
  const clips = parts.clips.map((clip) => clip.start_seconds + clip.duration_seconds);
  return Math.max(parts.beat_seconds, sections, ...clips, 0);
}

export function clampDockHeight(heightPx: number, windowHeightPx: number): number {
  const max = Math.max(MIN_DOCK_PX, Math.floor(windowHeightPx * MAX_DOCK_SHARE));
  return Math.min(max, Math.max(MIN_DOCK_PX, Math.round(heightPx)));
}
