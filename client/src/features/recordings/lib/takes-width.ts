export const DEFAULT_TAKES_PX = 340;
export const MIN_TAKES_PX = 280;
export const MAX_TAKES_PX = 640;

// The page narrows it further on a small window, so the booth keeps room for its controls.
export function clampTakesWidth(width: number): number {
  return Math.round(Math.min(MAX_TAKES_PX, Math.max(MIN_TAKES_PX, width)));
}
