import { BPM_MAX, BPM_MIN } from "./app-links";

export const TAP_RESET_MS = 2000;
export const TAPS_AVERAGED = 4;
const MS_PER_MINUTE = 60_000;

export function clampBpm(bpm: number): number {
  return Math.min(BPM_MAX, Math.max(BPM_MIN, Math.round(bpm)));
}

export function addTap(stamps: readonly number[], stamp: number): number[] {
  const previous = stamps.at(-1);
  if (previous !== undefined && stamp - previous > TAP_RESET_MS) return [stamp];
  return [...stamps, stamp].slice(-TAPS_AVERAGED);
}

export function bpmFromTaps(stamps: readonly number[]): number | null {
  if (stamps.length < 2) return null;
  const first = stamps[0];
  const last = stamps.at(-1);
  if (first === undefined || last === undefined || last <= first) return null;
  const averageIntervalMs = (last - first) / (stamps.length - 1);
  return clampBpm(MS_PER_MINUTE / averageIntervalMs);
}

export function parseBpm(value: string): number | null {
  if (!/^\d{2,3}$/.test(value.trim())) return null;
  const bpm = Number(value);
  return bpm >= BPM_MIN && bpm <= BPM_MAX ? bpm : null;
}
