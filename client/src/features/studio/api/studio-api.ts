import { queryOptions } from "@tanstack/react-query";
import {
  beatAnalysisState,
  beatDetail,
  renderPage,
  stemSplitPage,
  take,
  takePage,
  type BeatDetail,
  type StemSplit,
} from "@barz/shared";
import { queryKeyRoots } from "@/shared/api/query-keys";
import { request } from "@/shared/api/request";
import { takeSettling } from "@/shared/studio/take-settling";
import type { SplitProgress } from "../lib/song-progress";

// The shell reads other modules' records through their public endpoints, under their key roots,
// so their own invalidations refresh the rail and the timeline too.
const LIST_LIMIT = 100;
const SPLIT_POLL_MS = 5000;
const TAKE_POLL_MS = 2000;
const MASTER_POLL_MS = 3000;
const BEAT_POLL_MS = 2000;
const MASTER_LIST_LIMIT = 20;

// Under the recordings feature's per-song list key, so its invalidations after a take is kept,
// deleted or starred refresh the rail and the lanes too.
const songTakeLists = (songId: string) => [...queryKeyRoots.takes, "list", songId] as const;

// Under the mix feature's per-song masters key, so the Release page's invalidations after it
// queues or deletes a master refresh the rail too.
const songMasters = (songId: string) => [...queryKeyRoots.mix, "masters", songId] as const;

export const studioKeys = {
  songTakeLists,
  masters: (songId: string) => [...songMasters(songId), "studio"] as const,
  takes: (songId: string) => [...songTakeLists(songId), "studio"] as const,
  splits: () => [...queryKeyRoots.stems, "studio"] as const,
  beat: (beatId: string) => [...queryKeyRoots.beats, "studio", beatId] as const,
  // The beats and recordings features read the analysis under this key too.
  beatAnalysis: (beatId: string) => [...queryKeyRoots.beats, "analysis", beatId] as const,
};

export function songTakesQuery(songId: string) {
  return queryOptions({
    queryKey: studioKeys.takes(songId),
    queryFn: ({ signal }) =>
      request(takePage, {
        method: "GET",
        url: `/songs/${encodeURIComponent(songId)}/takes`,
        params: { limit: LIST_LIMIT },
        signal,
      }),
    // A kept take joins its lane once processed, and Next on Mix waits for its analysis.
    refetchInterval: (query) =>
      query.state.data?.items.some(takeSettling) === true ? TAKE_POLL_MS : false,
  });
}

// A star on a timeline clip: the server unsets the lane's other best take in the same write.
export function setBestTake(takeId: string, isBest: boolean) {
  return request(take, {
    method: "PATCH",
    url: `/takes/${encodeURIComponent(takeId)}`,
    data: { is_best: isBest },
    headers: { "Content-Type": "application/merge-patch+json" },
  });
}

function isWorking(split: StemSplit): boolean {
  return split.status === "queued" || split.status === "running";
}

export function stemSplitsQuery() {
  return queryOptions({
    queryKey: studioKeys.splits(),
    queryFn: ({ signal }) =>
      request(stemSplitPage, {
        method: "GET",
        url: "/stem-splits",
        params: { limit: LIST_LIMIT },
        signal,
      }),
    refetchInterval: (query) =>
      query.state.data?.items.some(isWorking) === true ? SPLIT_POLL_MS : false,
  });
}

// The song's masters, newest first, for the Release step's status.
export function songMastersQuery(songId: string) {
  return queryOptions({
    queryKey: studioKeys.masters(songId),
    queryFn: ({ signal }) =>
      request(renderPage, {
        method: "GET",
        url: `/songs/${encodeURIComponent(songId)}/mix/renders`,
        params: { kind: "master", limit: MASTER_LIST_LIMIT },
        signal,
      }),
    refetchInterval: (query) =>
      query.state.data?.items.some(
        (item) => item.status === "queued" || item.status === "running",
      ) === true
        ? MASTER_POLL_MS
        : false,
  });
}

// Still being processed or measured: its audio or its tempo can still change.
export function beatIsSettling(beat: Pick<BeatDetail, "status" | "analysis_status">): boolean {
  return (
    beat.status === "processing" ||
    (beat.status === "ready" &&
      (beat.analysis_status === "pending" || beat.analysis_status === "running"))
  );
}

export function beatQuery(beatId: string) {
  return queryOptions({
    queryKey: studioKeys.beat(beatId),
    queryFn: ({ signal }) =>
      request(beatDetail, { method: "GET", url: `/beats/${encodeURIComponent(beatId)}`, signal }),
    refetchInterval: (query) =>
      query.state.data !== undefined && beatIsSettling(query.state.data) ? BEAT_POLL_MS : false,
  });
}

export function beatAnalysisQuery(beatId: string) {
  return queryOptions({
    queryKey: studioKeys.beatAnalysis(beatId),
    queryFn: ({ signal }) =>
      request(beatAnalysisState, {
        method: "GET",
        url: `/beats/${encodeURIComponent(beatId)}/analysis`,
        signal,
      }),
  });
}

// The newest split of this song decides the Stems step; failed splits count as none.
export function songSplitProgress(
  splits: readonly StemSplit[],
  songId: string,
): { progress: SplitProgress; stem_count: number } {
  const own = splits.filter((split) => split.source.song_id === songId);
  if (own.some(isWorking)) {
    return { progress: "working", stem_count: 0 };
  }
  const stems = own.find((split) => split.status === "ready")?.stems ?? null;
  if (stems !== null) {
    return { progress: "ready", stem_count: Object.keys(stems).length };
  }
  return { progress: "none", stem_count: 0 };
}
