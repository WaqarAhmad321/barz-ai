import { BEAT_BPM_MAX, BEAT_BPM_MIN } from "@barz/shared";

const RESET_GAP_MS = 2000;
const MIN_TAPS = 4;
const MAX_INTERVALS = 16;
const OUTLIER_SHARE = 0.3;
const MS_PER_MINUTE = 60_000;
const BPM_STEP = 100;

function median(values: readonly number[]): number {
  const sorted = [...values].sort((a, b) => a - b);
  const middle = Math.floor(sorted.length / 2);
  return sorted.length % 2 === 1
    ? (sorted[middle] ?? 0)
    : ((sorted[middle - 1] ?? 0) + (sorted[middle] ?? 0)) / 2;
}

// Taps restart after a 2-second pause; only the last 16 intervals count.
export function addTap(taps: readonly number[], nowMs: number): number[] {
  const last = taps.at(-1);
  const kept = last === undefined || nowMs - last > RESET_GAP_MS ? [] : taps;
  return [...kept, nowMs].slice(-(MAX_INTERVALS + 1));
}

// BPM from at least four taps: the median interval, ignoring intervals more than 30% off it.
export function tapBpm(taps: readonly number[]): number | null {
  if (taps.length < MIN_TAPS) {
    return null;
  }
  const intervals = taps.slice(1).map((tap, index) => tap - (taps[index] ?? tap));
  const middle = median(intervals);
  const steady = intervals.filter(
    (interval) => Math.abs(interval - middle) <= middle * OUTLIER_SHARE,
  );
  const interval = median(steady.length > 0 ? steady : intervals);
  return interval > 0 ? clampBpm(MS_PER_MINUTE / interval) : null;
}

export function clampBpm(bpm: number): number {
  return Math.round(Math.min(BEAT_BPM_MAX, Math.max(BEAT_BPM_MIN, bpm)) * BPM_STEP) / BPM_STEP;
}

export function formatBpm(bpm: number): string {
  return Number.isInteger(bpm) ? String(bpm) : bpm.toFixed(1);
}
