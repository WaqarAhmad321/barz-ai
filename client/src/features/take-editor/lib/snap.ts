import { barClock, barSeconds, type BarClock } from "@/shared/studio/draft-bars";

const TEMPO_AGREEMENT = 0.02;
const MS_PER_MINUTE = 60_000;
const BEATS_PER_BAR = 4;

// The displayed BPM is rounded, which over a whole song puts the last bars' lines tens of
// milliseconds off. The spacing of the detected downbeats keeps them on the beat.
export function measuredClock(
  bpm: number | null,
  downbeatsMs: readonly number[] | null,
): BarClock | null {
  const clock = barClock(bpm, downbeatsMs);
  const first = downbeatsMs?.[0];
  const last = downbeatsMs?.at(-1);
  if (clock === null || downbeatsMs === null || first === undefined || last === undefined) {
    return clock;
  }
  const barMs = (last - first) / (downbeatsMs.length - 1);
  const measured = (MS_PER_MINUTE * BEATS_PER_BAR) / barMs;
  return Math.abs(measured / clock.bpm - 1) <= TEMPO_AGREEMENT
    ? { ...clock, bpm: measured }
    : clock;
}

export const SNAP_CHOICES = ["off", "1/4", "1/8", "1/16"] as const;
export type SnapChoice = (typeof SNAP_CHOICES)[number];

const STEPS_PER_BAR: Record<Exclude<SnapChoice, "off">, number> = {
  "1/4": 4,
  "1/8": 8,
  "1/16": 16,
};

export function snapStepSeconds(clock: BarClock | null, choice: SnapChoice): number | null {
  return clock === null || choice === "off" ? null : barSeconds(clock.bpm) / STEPS_PER_BAR[choice];
}

// The nearest grid line, or the place the audio was recorded when that is nearer, so a region can
// always be put back exactly.
export function snapSeconds(
  seconds: number,
  clock: BarClock | null,
  choice: SnapChoice,
  home: number | null = null,
): number {
  const step = snapStepSeconds(clock, choice);
  if (step === null || clock === null) {
    return seconds;
  }
  const line = clock.origin_seconds + Math.round((seconds - clock.origin_seconds) / step) * step;
  return home !== null && Math.abs(home - seconds) < Math.abs(line - seconds) ? home : line;
}
