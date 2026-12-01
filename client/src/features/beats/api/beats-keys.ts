import { infiniteQueryOptions, queryOptions } from "@tanstack/react-query";
import type { Beat, BeatDetail } from "@barz/shared";
import { queryKeyRoots } from "@/shared/api/query-keys";
import {
  fetchBeat,
  fetchBeatAnalysis,
  fetchBeats,
  fetchBeatTags,
  fetchMatches,
  fetchPeaks,
  type BeatListParams,
} from "./beats-api";

const POLL_MS = 2000;

export const beatKeys = {
  all: () => queryKeyRoots.beats,
  list: (params: BeatListParams) => [...queryKeyRoots.beats, "list", params] as const,
  detail: (beatId: string) => [...queryKeyRoots.beats, "detail", beatId] as const,
  tags: () => [...queryKeyRoots.beats, "tags"] as const,
  analysis: (beatId: string) => [...queryKeyRoots.beats, "analysis", beatId] as const,
  peaks: (fileId: string) => [...queryKeyRoots.beats, "peaks", fileId] as const,
  matches: (songId: string) => [...queryKeyRoots.beats, "matches", songId] as const,
};

// A beat is still changing while it processes or its analysis runs; those views poll.
export function isSettling(beat: Pick<Beat, "status" | "analysis_status">): boolean {
  return (
    beat.status === "processing" ||
    beat.analysis_status === "pending" ||
    beat.analysis_status === "running"
  );
}

export const beatListQuery = (params: BeatListParams) =>
  infiniteQueryOptions({
    queryKey: beatKeys.list(params),
    queryFn: ({ pageParam, signal }) => fetchBeats(params, pageParam, signal),
    initialPageParam: null as string | null,
    getNextPageParam: (page) => page.next_cursor,
    refetchInterval: (query) =>
      query.state.data?.pages.some((page) =>
        page.items.some((item) => item.status !== "failed" && isSettling(item)),
      )
        ? POLL_MS
        : false,
  });

export const beatQuery = (beatId: string) =>
  queryOptions({
    queryKey: beatKeys.detail(beatId),
    queryFn: ({ signal }) => fetchBeat(beatId, signal),
    refetchInterval: (query) => {
      const data: BeatDetail | undefined = query.state.data;
      return data !== undefined && data.status !== "failed" && isSettling(data) ? POLL_MS : false;
    },
  });

export const beatTagsQuery = () =>
  queryOptions({ queryKey: beatKeys.tags(), queryFn: ({ signal }) => fetchBeatTags(signal) });

export const beatAnalysisQuery = (beatId: string) =>
  queryOptions({
    queryKey: beatKeys.analysis(beatId),
    queryFn: ({ signal }) => fetchBeatAnalysis(beatId, signal),
    refetchInterval: (query) =>
      query.state.data?.status === "queued" || query.state.data?.status === "running"
        ? POLL_MS
        : false,
  });

export const peaksQuery = (fileId: string) =>
  queryOptions({
    queryKey: beatKeys.peaks(fileId),
    queryFn: ({ signal }) => fetchPeaks(fileId, signal),
    staleTime: Number.POSITIVE_INFINITY,
  });

export const beatMatchesQuery = (songId: string) =>
  queryOptions({
    queryKey: beatKeys.matches(songId),
    queryFn: ({ signal }) => fetchMatches(songId, signal),
  });
