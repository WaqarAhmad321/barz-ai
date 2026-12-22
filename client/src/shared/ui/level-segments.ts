export type SegmentState = "off" | "ok" | "hot" | "clip";

export const HOT_FROM_DB = -12;
export const CLIP_FROM_DB = -3;
export const QUIET_BELOW_DB = -30;
export const DEFAULT_FLOOR_DB = -60;
export const DEFAULT_SEGMENTS = 24;
export const PEAK_HOLD_MS = 1000;

export function segmentThresholds(segments: number, floorDb: number): number[] {
  return Array.from({ length: segments }, (_, index) => floorDb + (index * -floorDb) / segments);
}

function zoneFor(upperBoundDb: number): Exclude<SegmentState, "off"> {
  if (upperBoundDb > CLIP_FROM_DB) {
    return "clip";
  }
  return upperBoundDb > HOT_FROM_DB ? "hot" : "ok";
}

export function levelToSegments(
  levelDb: number,
  segments: number = DEFAULT_SEGMENTS,
  floorDb: number = DEFAULT_FLOOR_DB,
): SegmentState[] {
  const span = -floorDb / segments;
  return segmentThresholds(segments, floorDb).map((threshold) =>
    levelDb > threshold ? zoneFor(threshold + span) : "off",
  );
}

export function segmentIndexFor(levelDb: number, segments: number, floorDb: number): number {
  const lit = segmentThresholds(segments, floorDb).filter(
    (threshold) => levelDb > threshold,
  ).length;
  return lit - 1;
}

export interface HeldPeak {
  readonly db: number;
  readonly at: number;
}

export function holdPeak(previous: HeldPeak | null, peakDb: number, now: number): HeldPeak {
  if (previous === null || peakDb >= previous.db || now - previous.at > PEAK_HOLD_MS) {
    return { db: peakDb, at: now };
  }
  return previous;
}

// What an input's peak means to the person at the microphone: a level they can use, or what to fix.
export function inputLevelText(peakDb: number): string {
  const peak = Math.round(peakDb);
  if (peak > CLIP_FROM_DB) {
    return "Too loud";
  }
  if (peak < QUIET_BELOW_DB) {
    return "Too quiet";
  }
  return `${peak < 0 ? "−" : ""}${String(Math.abs(peak))} dB`;
}
