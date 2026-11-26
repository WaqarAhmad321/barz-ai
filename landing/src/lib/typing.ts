import type { MarkedBar } from "./marks";

export const TYPE_MS_PER_CHARACTER = 28;
export const HOLD_MS = 2400;
export const ERASE_MS_PER_STEP = 14;
export const ERASE_CHARACTERS_PER_STEP = 3;

export interface ExampleStep {
  at: number;
  bars: readonly MarkedBar[];
}

export interface ExampleTrack {
  text: string;
  steps: readonly ExampleStep[];
}

export type TypingPhase = "hold" | "erase" | "type" | "done";

export interface TypingFrame {
  example: number;
  characters: number;
  phase: TypingPhase;
  finalRound: boolean;
}

export function firstFrame(tracks: readonly ExampleTrack[]): TypingFrame {
  return {
    example: 0,
    characters: tracks[0]?.text.length ?? 0,
    phase: tracks.length > 1 ? "hold" : "done",
    finalRound: false,
  };
}

export interface TypingStep {
  frame: TypingFrame;
  delayMs: number;
}

// Plays every example once and comes back to the first one, which is where it stops (M4, M9).
export function nextFrame(frame: TypingFrame, tracks: readonly ExampleTrack[]): TypingStep | null {
  const length = tracks[frame.example]?.text.length ?? 0;
  switch (frame.phase) {
    case "done":
      return null;
    case "hold":
      return { frame: { ...frame, phase: "erase" }, delayMs: HOLD_MS };
    case "erase": {
      const characters = Math.max(0, frame.characters - ERASE_CHARACTERS_PER_STEP);
      if (characters > 0) return { frame: { ...frame, characters }, delayMs: ERASE_MS_PER_STEP };
      const isLast = frame.example === tracks.length - 1;
      const example = isLast ? 0 : frame.example + 1;
      return {
        frame: { example, characters: 0, phase: "type", finalRound: isLast },
        delayMs: ERASE_MS_PER_STEP,
      };
    }
    case "type": {
      if (frame.characters < length) {
        return {
          frame: { ...frame, characters: frame.characters + 1 },
          delayMs: TYPE_MS_PER_CHARACTER,
        };
      }
      return {
        frame: { ...frame, phase: frame.finalRound ? "done" : "hold" },
        delayMs: 0,
      };
    }
  }
}

export function stepAt(track: ExampleTrack, characters: number): ExampleStep | null {
  let current: ExampleStep | null = null;
  for (const step of track.steps) {
    if (step.at <= characters) current = step;
  }
  return current;
}

export interface VisibleBar {
  text: string;
  bar: MarkedBar | null;
}

export function visibleBars(track: ExampleTrack, characters: number): VisibleBar[] {
  const typed = track.text.slice(0, characters).split("\n");
  const step = stepAt(track, characters);
  return typed.map((text, index) => {
    const bar = step?.bars[index] ?? null;
    if (!bar) return { text, bar: null };
    const marks = bar.marks.filter((mark) => mark.end <= text.length);
    return { text, bar: { ...bar, text, marks } };
  });
}
