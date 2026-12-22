import { infiniteQueryOptions, queryOptions } from "@tanstack/react-query";
import {
  beatAnalysisState,
  beatDetail,
  jobAccepted,
  take,
  takeAnalysisState,
  takeCreated,
  takePage,
  type TakeMetadata,
  type TakePatch,
} from "@barz/shared";
import { http } from "@/shared/api/http";
import { queryKeyRoots } from "@/shared/api/query-keys";
import { request } from "@/shared/api/request";
import { takeSettling } from "@/shared/studio/take-settling";

const MERGE_PATCH = { "Content-Type": "application/merge-patch+json" };
const UPLOAD_TIMEOUT_MS = 10 * 60_000;
const POLL_MS = 2000;

const takePath = (takeId: string) => `/takes/${encodeURIComponent(takeId)}`;
const songTakesPath = (songId: string) => `/songs/${encodeURIComponent(songId)}/takes`;

export const recordingKeys = {
  all: () => queryKeyRoots.takes,
  list: (songId: string) => [...queryKeyRoots.takes, "list", songId] as const,
  detail: (takeId: string) => [...queryKeyRoots.takes, "detail", takeId] as const,
};

// Takes read the song's beat; the keys match the beats feature's, so both share one cache entry.
const beatKey = (beatId: string) => [...queryKeyRoots.beats, "detail", beatId] as const;
const beatAnalysisKey = (beatId: string) => [...queryKeyRoots.beats, "analysis", beatId] as const;

export const takesQuery = (songId: string) =>
  infiniteQueryOptions({
    queryKey: recordingKeys.list(songId),
    queryFn: ({ pageParam, signal }) =>
      request(takePage, {
        method: "GET",
        url: songTakesPath(songId),
        params: { limit: 50, ...(pageParam === null ? {} : { cursor: pageParam }) },
        signal,
      }),
    initialPageParam: null as string | null,
    getNextPageParam: (page) => page.next_cursor,
    refetchInterval: (query) =>
      query.state.data?.pages.some((page) => page.items.some(takeSettling)) ? POLL_MS : false,
  });

export const takeQuery = (takeId: string) =>
  queryOptions({
    queryKey: recordingKeys.detail(takeId),
    queryFn: ({ signal }) => request(take, { method: "GET", url: takePath(takeId), signal }),
    refetchInterval: (query) =>
      query.state.data !== undefined && takeSettling(query.state.data) ? POLL_MS : false,
  });

// Shares the analysis feature's cache entry; the takes list's own polling says when it is ready.
export const takeAnalysisQuery = (takeId: string) =>
  queryOptions({
    queryKey: [...queryKeyRoots.analysis, "take", takeId] as const,
    queryFn: ({ signal }) =>
      request(takeAnalysisState, { method: "GET", url: `${takePath(takeId)}/analysis`, signal }),
  });

export const songBeatQuery = (beatId: string) =>
  queryOptions({
    queryKey: beatKey(beatId),
    queryFn: ({ signal }) =>
      request(beatDetail, { method: "GET", url: `/beats/${encodeURIComponent(beatId)}`, signal }),
    refetchInterval: (query) => (query.state.data?.status === "processing" ? POLL_MS : false),
  });

export const songBeatAnalysisQuery = (beatId: string) =>
  queryOptions({
    queryKey: beatAnalysisKey(beatId),
    queryFn: ({ signal }) =>
      request(beatAnalysisState, {
        method: "GET",
        url: `/beats/${encodeURIComponent(beatId)}/analysis`,
        signal,
      }),
  });

export function createTake(
  songId: string,
  file: Blob,
  fileName: string,
  metadata: TakeMetadata,
  idempotencyKey: string | null,
  onProgress: (fraction: number) => void,
  signal?: AbortSignal,
) {
  const form = new FormData();
  form.append("metadata", JSON.stringify(metadata));
  form.append("file", file, fileName);
  return request(takeCreated, {
    method: "POST",
    url: songTakesPath(songId),
    data: form,
    timeout: UPLOAD_TIMEOUT_MS,
    headers: idempotencyKey === null ? {} : { "Idempotency-Key": idempotencyKey },
    ...(signal === undefined ? {} : { signal }),
    onUploadProgress: (event) => {
      if (event.total !== undefined && event.total > 0) {
        onProgress(event.loaded / event.total);
      }
    },
  });
}

export function patchTake(takeId: string, patch: TakePatch) {
  return request(take, {
    method: "PATCH",
    url: takePath(takeId),
    data: patch,
    headers: MERGE_PATCH,
  });
}

export async function deleteTake(takeId: string): Promise<void> {
  await http.delete(takePath(takeId));
}

export function retryTakeProcessing(takeId: string) {
  return request(jobAccepted, { method: "POST", url: `${takePath(takeId)}/processing` });
}
