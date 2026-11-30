import { useEffect } from "react";
import { useTransport } from "@/shared/audio/transport-context";

const MS_PER_SECOND = 1000;

export interface PlaybackTake {
  readonly id: string;
  readonly buffer: AudioBuffer;
  readonly offsetMs: number;
  readonly gain: number;
  readonly muted: boolean;
}

// The transport timeline starts at the earliest sound: a take that starts before the beat
// (a negative offset, during the count-in) pushes the beat later by the same amount.
export function timelineShiftSeconds(takes: readonly { offsetMs: number }[]): number {
  return Math.max(0, ...takes.map((take) => -take.offsetMs / MS_PER_SECOND));
}

// Puts the beat and each take on the shared transport so a take's first sample plays at its
// beat time; seeking, looping, gain and mute keep that relation.
export function useTakePlayback(
  beat: AudioBuffer | null,
  beatGain: number,
  takes: readonly PlaybackTake[],
) {
  const transport = useTransport();
  const shift = timelineShiftSeconds(takes);

  useEffect(() => {
    if (beat === null) {
      return;
    }
    transport.setSource({
      id: "beat",
      buffer: beat,
      offset_seconds: shift,
      gain: beatGain,
      muted: false,
    });
    return () => {
      transport.removeSource("beat");
    };
  }, [transport, beat, beatGain, shift]);

  useEffect(() => {
    for (const take of takes) {
      transport.setSource({
        id: take.id,
        buffer: take.buffer,
        offset_seconds: take.offsetMs / MS_PER_SECOND + shift,
        gain: take.gain,
        muted: take.muted,
      });
    }
    return () => {
      for (const take of takes) {
        transport.removeSource(take.id);
      }
    };
  }, [transport, takes, shift]);

  return { shiftSeconds: shift };
}
