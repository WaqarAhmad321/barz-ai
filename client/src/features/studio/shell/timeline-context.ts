import { createContext, use } from "react";

export interface TimelineState {
  readonly open: boolean;
  readonly heightPx: number;
  readonly setOpen: (open: boolean) => void;
  readonly toggle: () => void;
  readonly setHeight: (heightPx: number) => void;
}

export const TimelineContext = createContext<TimelineState | null>(null);

export function useTimeline(): TimelineState {
  const state = use(TimelineContext);
  if (state === null) {
    throw new Error("useTimeline needs the studio's TimelineProvider above it.");
  }
  return state;
}
