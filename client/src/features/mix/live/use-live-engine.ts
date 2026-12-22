import {
  queryOptions,
  useQueries,
  useQuery,
  useQueryClient,
  type UseQueryResult,
} from "@tanstack/react-query";
import {
  useCallback,
  useEffect,
  useEffectEvent,
  useMemo,
  useRef,
  useState,
  useSyncExternalStore,
} from "react";
import type { Mix } from "@barz/shared";
import { getAudioContext } from "@/shared/audio/audio-context";
import { useTransport } from "@/shared/audio/transport-context";
import { decodedFileQuery } from "@/shared/audio/use-decoded";
import { mixBeatQuery, mixKeys, songTakesQuery } from "../api/mix-api";
import { approximateLoudnessDb } from "./dsp-math";
import {
  LiveEngine,
  type DecodedAudio,
  type LiveSide,
  type LiveSources,
  type LiveTake,
} from "./engine";

const liveAudioKey = () => [...mixKeys.all(), "live-audio"] as const;

function peakOf(channels: readonly Float32Array[]): number {
  let peak = 0;
  for (const channel of channels) {
    for (const sample of channel) {
      peak = Math.max(peak, Math.abs(sample));
    }
  }
  return peak;
}

// A take's or beat's sync copy, the buffer the transport decoded too, with its peak and its
// approximate loudness, which the live input stage normalises to −20.
const liveAudioQuery = (fileId: string) =>
  queryOptions({
    queryKey: [...liveAudioKey(), fileId] as const,
    queryFn: async ({ client }): Promise<DecodedAudio> => {
      const buffer = await client.query(decodedFileQuery(fileId));
      const channels = Array.from({ length: buffer.numberOfChannels }, (_, channel) =>
        buffer.getChannelData(channel),
      );
      return {
        buffer,
        loudnessDb: approximateLoudnessDb(channels, buffer.sampleRate),
        peak: peakOf(channels),
      };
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

export interface LiveMix {
  readonly status: LiveStatus;
  readonly side: LiveSide;
  readonly matchLoudness: boolean;
  readonly matchDb: number;
  readonly matchCapped: boolean;
  readonly analyser: AnalyserNode | null;
  readonly setSide: (side: LiveSide) => void;
  readonly setMatchLoudness: (on: boolean) => void;
  readonly update: (mix: Mix) => void;
  readonly meterNode: (id: string) => AudioNode | null;
  // Settles once the live mix can sound, or has failed and the transport plays the plain takes.
  readonly settled: () => Promise<void>;
  readonly retry: () => void;
}

// The live mix on the studio transport: fetches and decodes the beat and every track's take, runs
// them through the live engine, and keeps it in step with the mix. `latest` reads the mix with
// edits newer than this render, so a late render never moves a control's sound back.
export function useLiveMix(songId: string, mix: Mix, latest: () => Mix): LiveMix {
  const queryClient = useQueryClient();
  const transport = useTransport();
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

  const load = useEffectEvent((ready: LiveSources) => {
    void engine.load(latest(), ready);
  });
  useEffect(() => {
    if (sources !== null) {
      load(sources);
    }
  }, [mix, sources]);
  useEffect(() => engine.follow(transport), [engine, transport]);
  useEffect(() => engine.dispose, [engine]);

  const snapshot = useSyncExternalStore(engine.subscribe, engine.getSnapshot);
  const error = takes.error ?? beat.error ?? audio.error ?? snapshot.error;
  const status: LiveStatus =
    error !== null ? "error" : snapshot.status === "ready" ? "ready" : "loading";

  const loading = useRef(true);
  const waiting = useRef<(() => void)[]>([]);
  useEffect(() => {
    loading.current = status === "loading";
    if (status !== "loading") {
      for (const resolve of waiting.current.splice(0)) {
        resolve();
      }
    }
  }, [status]);
  const settled = useCallback(
    () =>
      loading.current
        ? new Promise<void>((resolve) => {
            waiting.current.push(resolve);
          })
        : Promise.resolve(),
    [],
  );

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
      void engine.load(latest(), sources);
    }
  }

  return {
    status,
    side: snapshot.side,
    matchLoudness: snapshot.matchLoudness,
    matchDb: snapshot.matchDb,
    matchCapped: snapshot.matchCapped,
    analyser: status === "ready" ? engine.analyser : null,
    setSide: engine.setSide,
    setMatchLoudness: engine.setMatchLoudness,
    update: engine.update,
    meterNode: engine.meterNode,
    settled,
    retry,
  };
}
