import { createContext, use, useMemo } from "react";
import { barClock, type BarClock } from "./draft-bars";
import { useStudio } from "./studio-context";

// The linked beat's detected downbeats (ms), given by the studio's session once its analysis is
// read; null before that, and outside a studio session.
export const BeatDownbeatsContext = createContext<readonly number[] | null>(null);

// The song's bar clock: the beat's BPM with bar 1 on its first detected downbeat.
export function useBarClock(): BarClock | null {
  const { song } = useStudio();
  const downbeats = use(BeatDownbeatsContext);
  const bpm = song.beat?.bpm ?? null;
  const firstDownbeatMs = downbeats?.[0] ?? null;
  return useMemo(
    () => barClock(bpm, firstDownbeatMs === null ? null : [firstDownbeatMs]),
    [bpm, firstDownbeatMs],
  );
}
