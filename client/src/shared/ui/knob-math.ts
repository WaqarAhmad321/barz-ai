export const KNOB_SWEEP_DEGREES = 270;
export const KNOB_START_DEGREES = 135;
export const DRAG_PIXELS_FOR_FULL_RANGE = 200;
export const FINE_DIVISOR = 10;
export const PAGE_STEPS = 10;

export interface KnobRange {
  readonly min: number;
  readonly max: number;
  readonly step: number;
}

export function clampToRange(value: number, range: KnobRange): number {
  const stepped = Math.round((value - range.min) / range.step) * range.step + range.min;
  const decimals = Math.max(0, -Math.floor(Math.log10(range.step)));
  return Math.min(range.max, Math.max(range.min, Number(stepped.toFixed(decimals))));
}

export function valueFraction(value: number, range: KnobRange): number {
  return range.max === range.min ? 0 : (value - range.min) / (range.max - range.min);
}

export function dragValue(
  startValue: number,
  deltaPx: number,
  fine: boolean,
  range: KnobRange,
): number {
  const perPixel = (range.max - range.min) / DRAG_PIXELS_FOR_FULL_RANGE / (fine ? FINE_DIVISOR : 1);
  return clampToRange(startValue + deltaPx * perPixel, range);
}

export type KnobKey =
  "ArrowUp" | "ArrowRight" | "ArrowDown" | "ArrowLeft" | "PageUp" | "PageDown" | "Home" | "End";

export function isKnobKey(key: string): key is KnobKey {
  return [
    "ArrowUp",
    "ArrowRight",
    "ArrowDown",
    "ArrowLeft",
    "PageUp",
    "PageDown",
    "Home",
    "End",
  ].includes(key);
}

export function keyValue(key: KnobKey, value: number, range: KnobRange): number {
  const moves: Record<KnobKey, number> = {
    ArrowUp: value + range.step,
    ArrowRight: value + range.step,
    ArrowDown: value - range.step,
    ArrowLeft: value - range.step,
    PageUp: value + range.step * PAGE_STEPS,
    PageDown: value - range.step * PAGE_STEPS,
    Home: range.min,
    End: range.max,
  };
  return clampToRange(moves[key], range);
}

function polar(cx: number, cy: number, radius: number, degrees: number): [number, number] {
  const radians = (degrees * Math.PI) / 180;
  return [cx + radius * Math.cos(radians), cy + radius * Math.sin(radians)];
}

export function arcPath(cx: number, cy: number, radius: number, fraction: number): string {
  const clamped = Math.min(1, Math.max(0, fraction));
  if (clamped === 0) {
    return "";
  }
  const end = KNOB_START_DEGREES + KNOB_SWEEP_DEGREES * clamped;
  const [sx, sy] = polar(cx, cy, radius, KNOB_START_DEGREES);
  const [ex, ey] = polar(cx, cy, radius, end);
  const largeArc = KNOB_SWEEP_DEGREES * clamped > 180 ? 1 : 0;
  return `M ${sx.toFixed(3)} ${sy.toFixed(3)} A ${radius} ${radius} 0 ${largeArc} 1 ${ex.toFixed(3)} ${ey.toFixed(3)}`;
}

export function pointerEnd(
  cx: number,
  cy: number,
  radius: number,
  fraction: number,
): [number, number] {
  return polar(
    cx,
    cy,
    radius,
    KNOB_START_DEGREES + KNOB_SWEEP_DEGREES * Math.min(1, Math.max(0, fraction)),
  );
}
