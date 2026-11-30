import { useQuery } from "@tanstack/react-query";
import { useMemo } from "react";
import { takeOffsetMs, type Take, type TakeAnalysis } from "@barz/shared";
import { resumeAudioContext } from "@/shared/audio/audio-context";
import { useTransport } from "@/shared/audio/transport-context";
import { useDecoded } from "@/shared/audio/use-decoded";
import { useTakePlayback } from "@/shared/audio/use-take-playback";
import { offsetOf, rowSpan, type PerformedBar } from "../lib/delivery";
import { takeBeatQuery } from "./analysis-api";

const MS_PER_SECOND = 1000;
const BEAT_GAIN = 0.8;

export interface PlayableTake {
  readonly take: Take;
  readonly analysis: TakeAnalysis;
}

// Puts the beat and up to two takes on the shared transport and plays or loops one take's bar
// from a beat before it, with the other take muted.
export function useBarPlayback(
  beatId: string | null,
  entries: readonly PlayableTake[],
  beats: readonly number[],
) {
  const transport = useTransport();
  const beat = useQuery({ ...takeBeatQuery(beatId ?? ""), enabled: beatId !== null });
  const beatAudio = useDecoded(beat.data?.files.sync_id ?? null);
  const first = useDecoded(entries[0]?.take.files.sync_id ?? null);
  const second = useDecoded(entries[1]?.take.files.sync_id ?? null);
  const takes = useMemo(() => {
    const buffers = [first.data, second.data];
    return entries.flatMap((entry, index) => {
      const buffer = buffers[index];
      return buffer === undefined
        ? []
        : [
            {
              id: entry.take.id,
              buffer,
              offsetMs: takeOffsetMs(entry.take.timing),
              gain: 1,
              muted: false,
            },
          ];
    });
  }, [entries, first.data, second.data]);
  const { shiftSeconds } = useTakePlayback(beatAudio.data ?? null, BEAT_GAIN, takes);
  const ready =
    takes.length === entries.length && (beatId === null || beatAudio.data !== undefined);

  function region(entry: PlayableTake, bar: PerformedBar) {
    const offsetMs =
      entry.analysis.words.length > 0
        ? offsetOf(entry.analysis.words)
        : takeOffsetMs(entry.take.timing);
    const span = rowSpan(bar, offsetMs, beats);
    return {
      start: Math.max(0, (span.startMs - (span.beatMs ?? 0)) / MS_PER_SECOND + shiftSeconds),
      end: span.endMs / MS_PER_SECOND + shiftSeconds,
    };
  }

  function solo(takeId: string) {
    for (const entry of entries) {
      transport.setMuted(entry.take.id, entry.take.id !== takeId);
    }
  }

  function start(takeId: string, bar: PerformedBar, loop: boolean) {
    const entry = entries.find((item) => item.take.id === takeId);
    if (entry === undefined) {
      return;
    }
    const { start: from, end } = region(entry, bar);
    solo(takeId);
    transport.setLoop(loop ? { start: from, end } : null);
    transport.seek(from);
    void resumeAudioContext().then(() => transport.play());
  }

  return {
    ready,
    play: (takeId: string, bar: PerformedBar) => {
      start(takeId, bar, false);
    },
    loop: (takeId: string, bar: PerformedBar) => {
      start(takeId, bar, true);
    },
  };
}
