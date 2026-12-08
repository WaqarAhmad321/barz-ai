import {
  queryOptions,
  useQueries,
  useQuery,
  useQueryClient,
  type UseQueryResult,
} from "@tanstack/react-query";
import { useEffect, useMemo, useState, useSyncExternalStore } from "react";
import type { Mix } from "@barz/shared";
import { getAudioContext } from "@/shared/audio/audio-context";
import { decodeFile } from "@/shared/audio/decode";
import type { LoopRegion } from "@/shared/audio/transport-clock";
import { mixBeatQuery, mixKeys, songTakesQuery } from "../api/mix-api";
import { approximateLoudnessDb } from "./dsp-math";
import {
  LiveEngine,
  type DecodedAudio,
  type LivePlayback,
  type LiveSources,
  type LiveTake,
  type LiveView,
} from "./engine";

const liveAudioKey = () => [...mixKeys.all(), "live-audio"] as const;

// A take's or beat's sync copy (the browser's lossless copy for anything timed), decoded once
// with its approximate loudness, which the live input stage normalises to −20.
export const liveAudioQuery = (fileId: string) =>
  queryOptions({
    queryKey: [...liveAudioKey(), fileId] as const,
    queryFn: async ({ signal }): Promise<DecodedAudio> => {
      const buffer = await decodeFile(fileId, signal);
      const channels = Array.from({ length: buffer.numberOfChannels }, (_, channel) =>
        buffer.getChannelData(channel),
      );
      return { buffer, loudnessDb: approximateLoudnessDb(channels, buffer.sampleRate) };
    },
    staleTime: Number.POSITIVE_INFINITY,
    structuralSharing: false,
  });

interface DecodedSet {
  readonly pending: boolean;
  readonly error: Error | null;
  readonly decoded: readonly (DecodedAudio | undefined)[];
}

function combineDecoded(results: UseQueryResult<DecodedAudio>[]): DecodedSet {
  return {
    pending: results.some((result) => result.isPending),
    error: results.find((result) => result.error !== null)?.error ?? null,
    decoded: results.map((result) => result.data),
  };
}

export type LiveStatus = "loading" | "ready" | "error";

export interface LiveEngineControls {
  readonly status: LiveStatus;
  readonly error: Error | null;
  readonly playback: LivePlayback;
  readonly duration: number;
  readonly loop: LoopRegion | null;
  readonly analyser: AnalyserNode | null;
  readonly play: () => Promise<void>;
  readonly pause: () => void;
  readonly seek: (seconds: number) => void;
  readonly setLoop: (loop: LoopRegion | null) => void;
  readonly currentTime: () => number;
  readonly retry: () => void;
}

const NO_SOLO: readonly string[] = [];

// Live mode for the mixer: fetches and decodes the beat and every track's take, runs them through
// the live engine, and keeps it in step with the mix as knobs move.
export function useLiveEngine(
  songId: string,
  mix: Mix,
  options: { readonly solo?: readonly string[]; readonly master?: boolean } = {},
): LiveEngineControls {
  const queryClient = useQueryClient();
  const [engine] = useState(() => new LiveEngine(getAudioContext()));
  const takes = useQuery(songTakesQuery(songId));
  const beat = useQuery({ ...mixBeatQuery(mix.beat_id ?? ""), enabled: mix.beat_id !== null });

  const beatFileId = mix.beat_id === null ? null : (beat.data?.files.sync_id ?? null);
  const takeIdsKey = mix.tracks.map((track) => track.take_id).join(",");
  const takeFiles = useMemo(() => {
    const wanted = new Set(takeIdsKey.split(","));
    return (takes.data?.items ?? []).flatMap((take) =>
      wanted.has(take.id) && take.files.sync_id !== null
        ? [{ takeId: take.id, fileId: take.files.sync_id, offsetMs: take.offset_ms }]
        : [],
    );
  }, [takes.data, takeIdsKey]);
  const fileIds = useMemo(
    () => [
      ...new Set([
        ...(beatFileId === null ? [] : [beatFileId]),
        ...takeFiles.map((file) => file.fileId),
      ]),
    ],
    [beatFileId, takeFiles],
  );
  const audio = useQueries({ queries: fileIds.map(liveAudioQuery), combine: combineDecoded });

  const sources = useMemo<LiveSources | null>(() => {
    if (takes.data === undefined || (mix.beat_id !== null && beat.data === undefined)) {
      return null;
    }
    if (audio.pending || audio.error !== null) {
      return null;
    }
    const byFile = new Map(fileIds.map((fileId, index) => [fileId, audio.decoded[index]]));
    const liveTakes = new Map<string, LiveTake>();
    for (const file of takeFiles) {
      const decoded = byFile.get(file.fileId);
      if (decoded !== undefined) {
        liveTakes.set(file.takeId, { ...decoded, offsetMs: file.offsetMs });
      }
    }
    return {
      beat: beatFileId === null ? null : (byFile.get(beatFileId) ?? null),
      takes: liveTakes,
      bpm: beat.data?.bpm ?? null,
    };
  }, [audio, beat.data, beatFileId, fileIds, mix.beat_id, takeFiles, takes.data]);

  const soloKey = (options.solo ?? NO_SOLO).join(",");
  const master = options.master ?? false;
  const view = useMemo<LiveView>(
    () => ({ solo: soloKey === "" ? [] : soloKey.split(","), master }),
    [soloKey, master],
  );

  useEffect(() => {
    if (sources !== null) {
      void engine.load(mix, sources, view);
    }
  }, [engine, mix, sources, view]);

  useEffect(() => engine.dispose, [engine]);

  const snapshot = useSyncExternalStore(engine.subscribe, engine.getSnapshot);
  const error = takes.error ?? beat.error ?? audio.error ?? snapshot.error;
  const status: LiveStatus =
    error !== null ? "error" : snapshot.status === "ready" ? "ready" : "loading";

  function retry(): void {
    void queryClient.refetchQueries({
      queryKey: liveAudioKey(),
      type: "active",
      predicate: (query) => query.state.status === "error",
    });
    if (takes.isError) {
      void takes.refetch();
    }
    if (beat.isError) {
      void beat.refetch();
    }
    if (sources !== null && snapshot.status === "error") {
      void engine.load(mix, sources, view);
    }
  }

  return {
    status,
    error,
    playback: snapshot.playback,
    duration: snapshot.duration,
    loop: snapshot.loop,
    analyser: status === "ready" ? engine.analyser : null,
    play: engine.play,
    pause: engine.pause,
    seek: engine.seek,
    setLoop: engine.setLoop,
    currentTime: engine.currentTime,
    retry,
  };
}
