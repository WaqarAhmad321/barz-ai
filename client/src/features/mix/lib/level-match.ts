import type { Render } from "@barz/shared";

const HUNDREDTHS = 100;

export interface PlayedLoudness {
  // Integrated loudness of the file as it plays: the render's measurement plus any playback
  // gain baked into its listen copy. Null for silence.
  readonly lufs: number | null;
}

export function playedLoudness(render: Pick<Render, "measurements" | "playback_gain_db">) {
  const lufs = render.measurements?.integrated_lufs ?? null;
  return { lufs: lufs === null ? null : lufs + (render.playback_gain_db ?? 0) };
}

export interface LevelMatch {
  readonly a_db: number;
  readonly b_db: number;
  readonly matched: boolean;
}

// Turns the louder side down by the loudness difference, so louder never fakes better.
export function levelMatchGainDb(a: PlayedLoudness, b: PlayedLoudness): LevelMatch {
  if (a.lufs === null || b.lufs === null) {
    return { a_db: 0, b_db: 0, matched: false };
  }
  const difference = Math.round((a.lufs - b.lufs) * HUNDREDTHS) / HUNDREDTHS;
  return difference > 0
    ? { a_db: -difference, b_db: 0, matched: true }
    : { a_db: 0, b_db: difference, matched: true };
}

export function levelMatchText(match: LevelMatch, labels: { a: string; b: string }): string {
  if (!match.matched) return "Silent: not level matched";
  const [side, db] = match.a_db < 0 ? [labels.a, match.a_db] : [labels.b, match.b_db];
  if (db === 0) return "Level matched";
  return `Level matched: ${db.toFixed(1)} dB on ${side}`;
}

export function dbToGain(db: number): number {
  return 10 ** (db / 20);
}
