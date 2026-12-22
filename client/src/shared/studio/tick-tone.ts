export type TickTone = "on" | "early" | "late" | "unknown";

// A word against the take's own pocket: inside the tolerance it is on the beat.
export function tickTone(
  word: { readonly deviation_ms: number | null },
  pocketMs: number | null,
  toleranceMs: number | null,
): TickTone {
  if (word.deviation_ms === null || toleranceMs === null) {
    return "unknown";
  }
  const rel = word.deviation_ms - (pocketMs ?? 0);
  if (Math.abs(rel) <= toleranceMs) {
    return "on";
  }
  return rel < 0 ? "early" : "late";
}
