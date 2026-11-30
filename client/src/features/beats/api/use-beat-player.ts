import { useQuery } from "@tanstack/react-query";
import { useEffect } from "react";
import type { BeatAnalysis } from "@barz/shared";
import { getAudioContext } from "@/shared/audio/audio-context";
import { useTransport } from "@/shared/audio/transport-context";
import { clickBuffer } from "../lib/click-track";
import { fileUrl } from "./beats-api";
import { beatKeys } from "./beats-keys";

const BEAT_SOURCE = "beat";
const CLICK_SOURCE = "click";
const CLICK_GAIN = 0.7;

async function decode(fileId: string, signal: AbortSignal): Promise<AudioBuffer> {
  const response = await fetch(fileUrl(fileId), { credentials: "include", signal });
  if (!response.ok) {
    throw new Error(`The beat audio answered ${String(response.status)}.`);
  }
  return getAudioContext().decodeAudioData(await response.arrayBuffer());
}

// The sync copy plays through the shared transport, with a click on the grid's beats beside it.
export function useBeatPlayer(
  syncFileId: string | null,
  grid: BeatAnalysis["grid"] | null,
  clickOn: boolean,
) {
  const transport = useTransport();
  const audio = useQuery({
    queryKey: [...beatKeys.all(), "audio", syncFileId ?? ""],
    queryFn: ({ signal }) => decode(syncFileId ?? "", signal),
    enabled: syncFileId !== null,
    staleTime: Number.POSITIVE_INFINITY,
    structuralSharing: false,
  });
  const buffer = audio.data;

  // Keeps the transport's sources in step with the decoded audio and the current grid.
  useEffect(() => {
    if (buffer === undefined) {
      return;
    }
    transport.setSource({ id: BEAT_SOURCE, buffer, offset_seconds: 0, gain: 1, muted: false });
    if (grid !== null) {
      transport.setSource({
        id: CLICK_SOURCE,
        buffer: clickBuffer(getAudioContext(), buffer.duration, grid.beats_ms, grid.downbeats_ms),
        offset_seconds: 0,
        gain: CLICK_GAIN,
        muted: true,
      });
    }
    return () => {
      transport.removeSource(BEAT_SOURCE);
      transport.removeSource(CLICK_SOURCE);
    };
  }, [transport, buffer, grid]);

  useEffect(() => {
    if (buffer !== undefined && grid !== null) {
      transport.setMuted(CLICK_SOURCE, !clickOn);
    }
  }, [transport, buffer, grid, clickOn]);

  return {
    ready: buffer !== undefined,
    loading: audio.isPending && syncFileId !== null,
    error: audio.isError,
    duration: buffer?.duration ?? 0,
  };
}
