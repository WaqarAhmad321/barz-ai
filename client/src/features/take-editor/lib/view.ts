import type { BarClock } from "@/shared/studio/draft-bars";
import { DEFAULT_BEATS_PER_BAR, formatClock, secondsPerBeat } from "@/shared/audio/musical-time";

export const MIN_PIXELS_PER_SECOND = 8;
export const MAX_PIXELS_PER_SECOND = 1200;
export const ZOOM_STEP = 1.5;
const OPENING_SECONDS = 24;
const MS_PER_SECOND = 1000;
const MIN_BEAT_SPACING_PX = 10;

// What part of the timeline the window shows.
export interface View {
  readonly origin_seconds: number;
  readonly pixels_per_second: number;
  readonly scroll_px: number;
  readonly width_px: number;
}

export function clampZoom(pixelsPerSecond: number): number {
  return Math.min(MAX_PIXELS_PER_SECOND, Math.max(MIN_PIXELS_PER_SECOND, pixelsPerSecond));
}

export function openingZoom(widthPx: number, takeSeconds: number): number {
  return clampZoom(widthPx / Math.max(1, Math.min(takeSeconds, OPENING_SECONDS)));
}

export function secondsAtPixel(view: View, windowPx: number): number {
  return view.origin_seconds + (view.scroll_px + windowPx) / view.pixels_per_second;
}

export function pixelAtSeconds(view: View, seconds: number): number {
  return (seconds - view.origin_seconds) * view.pixels_per_second - view.scroll_px;
}

export interface GridLine {
  readonly seconds: number;
  readonly kind: "bar" | "beat" | "step";
}

// Bar and beat lines for the visible window, plus the snap step's lines once they have room.
export function gridLines(
  clock: BarClock | null,
  view: View,
  stepSeconds: number | null,
): GridLine[] {
  if (clock === null) {
    return [];
  }
  const beat = secondsPerBeat(clock.bpm);
  const roomy = (seconds: number) => seconds * view.pixels_per_second >= MIN_BEAT_SPACING_PX;
  const perBeat =
    stepSeconds !== null && stepSeconds < beat && roomy(stepSeconds)
      ? Math.round(beat / stepSeconds)
      : 1;
  const spacing = roomy(beat) ? beat / perBeat : beat * DEFAULT_BEATS_PER_BAR;
  const perBar = Math.round((beat * DEFAULT_BEATS_PER_BAR) / spacing);
  const first = Math.ceil((secondsAtPixel(view, 0) - clock.origin_seconds) / spacing);
  const last = Math.floor((secondsAtPixel(view, view.width_px) - clock.origin_seconds) / spacing);
  const lines: GridLine[] = [];
  for (let index = first; index <= last; index += 1) {
    const inBar = ((index % perBar) + perBar) % perBar;
    lines.push({
      seconds: clock.origin_seconds + index * spacing,
      kind: inBar === 0 ? "bar" : inBar % perBeat === 0 ? "beat" : "step",
    });
  }
  return lines;
}

// "12.3.2" counts bars and beats from bar 1; a pickup or a count-in reads as time only.
export function formatPlace(seconds: number, clock: BarClock | null): string {
  const time = `${seconds < 0 ? "−" : ""}${formatClock(Math.abs(seconds))}`;
  if (clock === null || seconds < clock.origin_seconds) {
    return time;
  }
  const beats = (seconds - clock.origin_seconds) / secondsPerBeat(clock.bpm) + 1e-6;
  const bar = Math.floor(beats / DEFAULT_BEATS_PER_BAR) + 1;
  const beat = Math.floor(beats % DEFAULT_BEATS_PER_BAR) + 1;
  return `Bar ${String(bar)}, beat ${String(beat)} · ${time}`;
}

export function formatShift(shiftSeconds: number): string {
  const ms = Math.round(shiftSeconds * MS_PER_SECOND);
  return ms === 0 ? "0 ms" : `${ms > 0 ? "+" : "−"}${String(Math.abs(ms))} ms`;
}
