export const BAR_WIDTH_PX = 2;
export const BAR_GAP_PX = 1;
export const BAR_RADIUS_PX = 1;
export const MIN_BAR_HEIGHT_PX = 1;
const ONE_SECOND = 1;
const PAGE_STEPS = 10;

export function barCount(widthPx: number): number {
  return Math.max(0, Math.floor((widthPx + BAR_GAP_PX) / (BAR_WIDTH_PX + BAR_GAP_PX)));
}

export function secondsAtOffset(
  offsetPx: number,
  widthPx: number,
  durationSeconds: number,
): number {
  if (widthPx <= 0) {
    return 0;
  }
  return Math.min(durationSeconds, Math.max(0, (offsetPx / widthPx) * durationSeconds));
}

export function stepSeconds(bpm: number | null | undefined): number {
  return bpm !== null && bpm !== undefined && bpm > 0 ? 60 / bpm : ONE_SECOND;
}

export type SeekKey =
  "ArrowLeft" | "ArrowRight" | "ArrowUp" | "ArrowDown" | "PageUp" | "PageDown" | "Home" | "End";

export function isSeekKey(key: string): key is SeekKey {
  return [
    "ArrowLeft",
    "ArrowRight",
    "ArrowUp",
    "ArrowDown",
    "PageUp",
    "PageDown",
    "Home",
    "End",
  ].includes(key);
}

export function seekTarget(key: SeekKey, position: number, duration: number, step: number): number {
  const moves: Record<SeekKey, number> = {
    ArrowLeft: position - step,
    ArrowDown: position - step,
    ArrowRight: position + step,
    ArrowUp: position + step,
    PageDown: position - step * PAGE_STEPS,
    PageUp: position + step * PAGE_STEPS,
    Home: 0,
    End: duration,
  };
  return Math.min(duration, Math.max(0, moves[key]));
}
