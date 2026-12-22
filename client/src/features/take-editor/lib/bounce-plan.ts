import { regionEnd, type Edit, type Region } from "./edit-model";

// A piece of the take to sound: what playback schedules and what the bounce renders.
export interface Segment {
  readonly start: number;
  readonly source: number;
  readonly length: number;
  readonly gain: number;
  readonly fade_in: number;
  readonly fade_out: number;
}

// Both at 48 kHz: 5 ms at a cut into silence, 10 ms where one region gives way to another.
export const FADE_SAMPLES = 240;
export const CROSSFADE_SAMPLES = 480;

interface Part {
  readonly start: number;
  readonly end: number;
  readonly shift: number;
  readonly gain_db: number;
  // How much more of its region lies hidden before and after the part.
  readonly room_before: number;
  readonly room_after: number;
}

function partOf(region: Region, start: number, end: number): Part {
  return {
    start,
    end,
    shift: region.start - region.source,
    gain_db: region.gain_db,
    room_before: start - region.start,
    room_after: regionEnd(region) - end,
  };
}

// What is heard of each region: the ones moved last cover the ones under them. A muted region
// makes no sound and hides nothing.
function audibleParts(edit: Edit): Part[] {
  const covered: { start: number; end: number }[] = [];
  const parts: Part[] = [];
  for (const region of edit.regions.toReversed()) {
    if (region.muted) {
      continue;
    }
    let from = region.start;
    const end = regionEnd(region);
    for (const block of covered.toSorted((a, b) => a.start - b.start)) {
      if (block.end <= from || block.start >= end) {
        continue;
      }
      if (block.start > from) {
        parts.push(partOf(region, from, block.start));
      }
      from = Math.max(from, block.end);
    }
    if (from < end) {
      parts.push(partOf(region, from, end));
    }
    covered.push({ start: region.start, end });
  }
  return parts.sort((a, b) => a.start - b.start);
}

// A split that moved nothing is not a cut: its two sides play on as one piece.
function joinUnmoved(parts: readonly Part[]): Part[] {
  const joined: Part[] = [];
  for (const part of parts) {
    const last = joined.at(-1);
    if (last?.end === part.start && last.shift === part.shift && last.gain_db === part.gain_db) {
      joined[joined.length - 1] = { ...last, end: part.end, room_after: part.room_after };
    } else {
      joined.push(part);
    }
  }
  return joined;
}

export function dbToGain(db: number): number {
  return 10 ** (db / 20);
}

function half(part: Part): number {
  return Math.floor((part.end - part.start) / 2);
}

export function bouncePlan(edit: Edit): Segment[] {
  const parts = joinUnmoved(audibleParts(edit));
  const shapes = parts.map((part) => ({
    start: part.start,
    end: part.end,
    fade_in: Math.min(FADE_SAMPLES, half(part)),
    fade_out: Math.min(FADE_SAMPLES, half(part)),
  }));
  parts.forEach((left, index) => {
    const right = parts[index + 1];
    const leftShape = shapes[index];
    const rightShape = shapes[index + 1];
    if (
      right === undefined ||
      leftShape === undefined ||
      rightShape === undefined ||
      left.end !== right.start
    ) {
      return;
    }
    const longest = Math.min(CROSSFADE_SAMPLES, half(left), half(right));
    // Two sides of one unmoved cut are the same audio, so either can run on under the other.
    const sameAudio = left.shift === right.shift;
    const intoRight = Math.min(longest, sameAudio ? longest : left.room_after);
    const intoLeft = Math.min(longest, right.room_before);
    if (intoRight > 0) {
      leftShape.end += intoRight;
      leftShape.fade_out = intoRight;
      rightShape.fade_in = intoRight;
    } else if (intoLeft > 0) {
      rightShape.start -= intoLeft;
      rightShape.fade_in = intoLeft;
      leftShape.fade_out = intoLeft;
    }
  });
  return shapes.map((shape, index) => ({
    start: shape.start,
    source: shape.start - (parts[index]?.shift ?? 0),
    length: shape.end - shape.start,
    gain: dbToGain(parts[index]?.gain_db ?? 0),
    fade_in: shape.fade_in,
    fade_out: shape.fade_out,
  }));
}

// The saved file always covers the whole original take, so a cut at either end stays as silence
// and nothing after it moves; a region dragged past an end makes the file longer. The API places
// a take to the millisecond, so the file starts on one.
export function bounceWindow(
  edit: Edit,
  earliest: number,
  samplesPerMs: number,
): { readonly start: number; readonly length: number } {
  const first = Math.min(earliest, edit.take.start, ...edit.regions.map((region) => region.start));
  const start = Math.floor(first / samplesPerMs) * samplesPerMs;
  const end = Math.max(edit.take.start + edit.take.length, ...edit.regions.map(regionEnd));
  return { start, length: end - start };
}
