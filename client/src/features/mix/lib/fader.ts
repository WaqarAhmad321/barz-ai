import type { MixTrack } from "@barz/shared";

function signedDb(value: number): string {
  return `${value > 0 ? "+" : ""}${value.toFixed(1)} dB`;
}

export function faderText(track: Pick<MixTrack, "auto_level" | "auto_gain_db" | "gain_trim_db">) {
  if (!track.auto_level) return `Gain ${signedDb(track.gain_trim_db)}`;
  const auto =
    track.auto_gain_db === null ? "Auto (after first mix)" : `Auto ${signedDb(track.auto_gain_db)}`;
  return `${auto} · Trim ${signedDb(track.gain_trim_db)}`;
}
