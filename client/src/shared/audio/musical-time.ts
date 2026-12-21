export const DEFAULT_BEATS_PER_BAR = 4;
export const DEFAULT_TICKS_PER_BEAT = 4;
const SECONDS_PER_MINUTE = 60;
const TENTHS_PER_SECOND = 10;
const FLOAT_TOLERANCE = 1e-6;
const BAR_DIGITS = 3;
const CLOCK_DIGITS = 2;

export interface MeterOptions {
  readonly bpm: number;
  readonly beatsPerBar?: number;
  readonly ticksPerBeat?: number;
}

export interface MusicalPosition {
  readonly bar: number;
  readonly beat: number;
  readonly tick: number;
}

export function secondsPerBeat(bpm: number): number {
  return SECONDS_PER_MINUTE / bpm;
}

export function toMusicalPosition(seconds: number, options: MeterOptions): MusicalPosition {
  const beatsPerBar = options.beatsPerBar ?? DEFAULT_BEATS_PER_BAR;
  const ticksPerBeat = options.ticksPerBeat ?? DEFAULT_TICKS_PER_BEAT;
  const tickSeconds = secondsPerBeat(options.bpm) / ticksPerBeat;
  const totalTicks = Math.floor(Math.max(0, seconds) / tickSeconds + FLOAT_TOLERANCE);
  const ticksPerBar = beatsPerBar * ticksPerBeat;
  return {
    bar: Math.floor(totalTicks / ticksPerBar) + 1,
    beat: Math.floor((totalTicks % ticksPerBar) / ticksPerBeat) + 1,
    tick: (totalTicks % ticksPerBeat) + 1,
  };
}

export function fromMusicalPosition(position: MusicalPosition, options: MeterOptions): number {
  const beatsPerBar = options.beatsPerBar ?? DEFAULT_BEATS_PER_BAR;
  const ticksPerBeat = options.ticksPerBeat ?? DEFAULT_TICKS_PER_BEAT;
  const beats =
    (position.bar - 1) * beatsPerBar + (position.beat - 1) + (position.tick - 1) / ticksPerBeat;
  return beats * secondsPerBeat(options.bpm);
}

export function formatMusicalPosition(position: MusicalPosition): string {
  return `${String(position.bar).padStart(BAR_DIGITS, "0")}.${position.beat}.${position.tick}`;
}

export function formatClock(seconds: number): string {
  const tenths = Math.floor(Math.max(0, seconds) * TENTHS_PER_SECOND + FLOAT_TOLERANCE);
  const minutes = Math.floor(tenths / (SECONDS_PER_MINUTE * TENTHS_PER_SECOND));
  const wholeSeconds = Math.floor(tenths / TENTHS_PER_SECOND) % SECONDS_PER_MINUTE;
  const tenth = tenths % TENTHS_PER_SECOND;
  return `${String(minutes).padStart(CLOCK_DIGITS, "0")}:${String(wholeSeconds).padStart(CLOCK_DIGITS, "0")}.${tenth}`;
}

export function formatDuration(seconds: number): string {
  const whole = Math.floor(Math.max(0, seconds) + FLOAT_TOLERANCE);
  const minutes = Math.floor(whole / SECONDS_PER_MINUTE);
  return `${minutes}:${String(whole % SECONDS_PER_MINUTE).padStart(CLOCK_DIGITS, "0")}`;
}

export function snapToBeat(seconds: number, bpm: number): number {
  const beat = secondsPerBeat(bpm);
  return Math.max(0, Math.round(seconds / beat) * beat);
}

export type RulerTickKind = "bar" | "beat" | "second";

export interface RulerTick {
  readonly seconds: number;
  readonly kind: RulerTickKind;
  readonly label: string | null;
}

export interface RulerWindow {
  readonly startSeconds: number;
  readonly endSeconds: number;
  readonly pixelsPerSecond: number;
  readonly bpm?: number | null;
  readonly beatsPerBar?: number;
  // Where bar 1 starts; the beats before it (a pickup) get ticks but no bar numbers.
  readonly originSeconds?: number;
}

const MIN_BEAT_SPACING_PX = 8;
const MIN_LABEL_SPACING_PX = 48;
const SECOND_STEPS = [1, 2, 5, 10, 15, 30, 60, 120, 300];

function barLabelEvery(barWidthPx: number): number {
  let every = 1;
  while (every * barWidthPx < MIN_LABEL_SPACING_PX) {
    every *= 2;
  }
  return every;
}

function beatTicks(window: RulerWindow, bpm: number): RulerTick[] {
  const beatsPerBar = window.beatsPerBar ?? DEFAULT_BEATS_PER_BAR;
  const origin = window.originSeconds ?? 0;
  const beat = secondsPerBeat(bpm);
  const beatWidth = beat * window.pixelsPerSecond;
  const labelEvery = barLabelEvery(beatWidth * beatsPerBar);
  const first = Math.floor((Math.max(0, window.startSeconds) - origin) / beat);
  const last = Math.ceil((window.endSeconds - origin) / beat);
  const ticks: RulerTick[] = [];
  for (let index = first; index <= last; index += 1) {
    const seconds = origin + index * beat;
    const isBar = ((index % beatsPerBar) + beatsPerBar) % beatsPerBar === 0;
    if (seconds < 0 || (!isBar && beatWidth < MIN_BEAT_SPACING_PX)) {
      continue;
    }
    const bar = Math.floor(index / beatsPerBar) + 1;
    const labelled = isBar && bar >= 1 && (bar - 1) % labelEvery === 0;
    ticks.push({ seconds, kind: isBar ? "bar" : "beat", label: labelled ? String(bar) : null });
  }
  return ticks;
}

function secondTicks(window: RulerWindow): RulerTick[] {
  const step =
    SECOND_STEPS.find((candidate) => candidate * window.pixelsPerSecond >= MIN_LABEL_SPACING_PX) ??
    SECOND_STEPS[SECOND_STEPS.length - 1] ??
    1;
  const first = Math.max(0, Math.floor(window.startSeconds / step));
  const last = Math.ceil(window.endSeconds / step);
  const ticks: RulerTick[] = [];
  for (let index = first; index <= last; index += 1) {
    const seconds = index * step;
    ticks.push({ seconds, kind: "second", label: formatDuration(seconds) });
  }
  return ticks;
}

export function rulerTicks(window: RulerWindow): RulerTick[] {
  if (window.pixelsPerSecond <= 0 || window.endSeconds <= window.startSeconds) {
    return [];
  }
  return window.bpm !== undefined && window.bpm !== null && window.bpm > 0
    ? beatTicks(window, window.bpm)
    : secondTicks(window);
}
