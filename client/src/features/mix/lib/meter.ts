// Level meters on the console: sample peaks in dBFS with a falling needle, drawn on a scale
// from the floor to 0 dB.
export const METER_FLOOR_DB = -60;
export const METER_FALL_DB_PER_SECOND = 24;
const DB_PER_DECADE = 20;

export function peakDb(samples: Iterable<number>): number {
  let peak = 0;
  for (const sample of samples) {
    peak = Math.max(peak, Math.abs(sample));
  }
  return peak === 0 ? METER_FLOOR_DB : Math.max(METER_FLOOR_DB, DB_PER_DECADE * Math.log10(peak));
}

export function meterFraction(db: number): number {
  return Math.min(1, Math.max(0, (db - METER_FLOOR_DB) / -METER_FLOOR_DB));
}

// A meter jumps up to a new peak and falls back at a steady rate.
export function fallTo(shownDb: number, peak: number, elapsedSeconds: number): number {
  return Math.max(peak, shownDb - METER_FALL_DB_PER_SECOND * elapsedSeconds, METER_FLOOR_DB);
}

export function meterText(db: number): string {
  if (db <= METER_FLOOR_DB) return "−∞";
  return `${db < 0 ? "−" : ""}${Math.abs(db).toFixed(1)}`;
}
