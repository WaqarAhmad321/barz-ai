import { queryOptions } from "@tanstack/react-query";
import { beatDetail, stemSplitPage, takePage, type StemSplit } from "@barz/shared";
import { queryKeyRoots } from "@/shared/api/query-keys";
import { request } from "@/shared/api/request";
import type { SplitProgress } from "../lib/song-progress";

// The shell reads other modules' records through their public endpoints, under their key roots,
// so their own invalidations refresh the rail and the timeline too.
const LIST_LIMIT = 100;
const SPLIT_POLL_MS = 5000;

export const studioKeys = {
  takes: (songId: string) => [...queryKeyRoots.takes, "studio", songId] as const,
  splits: () => [...queryKeyRoots.stems, "studio"] as const,
  beat: (beatId: string) => [...queryKeyRoots.beats, "studio", beatId] as const,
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

export function beatQuery(beatId: string) {
  return queryOptions({
    queryKey: studioKeys.beat(beatId),
    queryFn: ({ signal }) =>
      request(beatDetail, { method: "GET", url: `/beats/${encodeURIComponent(beatId)}`, signal }),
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
