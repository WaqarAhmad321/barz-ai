// What the stage's waveform shows: which seconds fit on it, and how loud each drawn bar is.

const LEAD_IN_SECONDS = 0.25;
// Lifts quiet vocals so their shape reads at stage size; silence stays flat and full scale full.
const LEVEL_CURVE = 0.7;

export interface PeakTrack {
  readonly data: readonly number[];
  readonly peaks_per_second: number;
  readonly start_seconds: number;
}

// The playhead runs in from the left edge to the middle, then the music scrolls under it. With
// `paged` (reduced motion) the picture holds still and turns a page when the playhead leaves it.
export function stageStart(
  headSeconds: number,
  visibleSeconds: number,
  earliestSeconds: number,
  paged: boolean,
): number {
  const first = Math.min(0, earliestSeconds) - LEAD_IN_SECONDS;
  if (paged) {
    return first + Math.max(0, Math.floor((headSeconds - first) / visibleSeconds)) * visibleSeconds;
  }
  return Math.max(first, headSeconds - visibleSeconds / 2);
}

// The loudest peak between two transport times as a drawn height (0..1); null outside the track.
export function levelBetween(track: PeakTrack, from: number, to: number): number | null {
  const start = Math.floor((from - track.start_seconds) * track.peaks_per_second);
  const end = Math.max(start + 1, Math.floor((to - track.start_seconds) * track.peaks_per_second));
  if (end <= 0 || start >= track.data.length) {
    return null;
  }
  let peak = 0;
  for (let index = Math.max(0, start); index < Math.min(end, track.data.length); index += 1) {
    peak = Math.max(peak, track.data[index] ?? 0);
  }
  return peak ** LEVEL_CURVE;
}
