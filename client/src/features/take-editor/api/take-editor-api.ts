import { queryOptions } from "@tanstack/react-query";
import {
  beatAnalysisState,
  beatDetail,
  take,
  takeAnalysisState,
  takeCreated,
  type TakeMetadata,
  type TakePatch,
} from "@barz/shared";
import { fileUrl } from "@/shared/api/files";
import { queryKeyRoots } from "@/shared/api/query-keys";
import { request } from "@/shared/api/request";
import { takeSettling } from "@/shared/studio/take-settling";
import { EDIT_SAMPLE_RATE } from "../lib/schedule";

const UPLOAD_TIMEOUT_MS = 10 * 60_000;
const POLL_MS = 2000;

const takePath = (takeId: string) => `/takes/${encodeURIComponent(takeId)}`;

// The keys match the recordings, beats and analysis features', so one cache entry serves them all.
export const takeEditorKeys = {
  take: (takeId: string) => [...queryKeyRoots.takes, "detail", takeId] as const,
  songTakes: (songId: string) => [...queryKeyRoots.takes, "list", songId] as const,
};

export const editedTakeQuery = (takeId: string) =>
  queryOptions({
    queryKey: takeEditorKeys.take(takeId),
    queryFn: ({ signal }) => request(take, { method: "GET", url: takePath(takeId), signal }),
    refetchInterval: (query) =>
      query.state.data !== undefined && takeSettling(query.state.data) ? POLL_MS : false,
  });

export const editorBeatQuery = (beatId: string) =>
  queryOptions({
    queryKey: [...queryKeyRoots.beats, "detail", beatId] as const,
    queryFn: ({ signal }) =>
      request(beatDetail, { method: "GET", url: `/beats/${encodeURIComponent(beatId)}`, signal }),
  });

export const editorBeatAnalysisQuery = (beatId: string) =>
  queryOptions({
    queryKey: [...queryKeyRoots.beats, "analysis", beatId] as const,
    queryFn: ({ signal }) =>
      request(beatAnalysisState, {
        method: "GET",
        url: `/beats/${encodeURIComponent(beatId)}/analysis`,
        signal,
      }),
  });

export const editorTakeAnalysisQuery = (takeId: string) =>
  queryOptions({
    queryKey: [...queryKeyRoots.analysis, "take", takeId] as const,
    queryFn: ({ signal }) =>
      request(takeAnalysisState, { method: "GET", url: `${takePath(takeId)}/analysis`, signal }),
  });

export const editorAudioQuery = (fileId: string) =>
  queryOptions({
    queryKey: [...queryKeyRoots.takes, "edit-audio", fileId] as const,
    queryFn: async ({ signal }) => {
      const response = await fetch(fileUrl(fileId), { credentials: "include", signal });
      if (!response.ok) {
        throw new Error(`The audio file answered ${String(response.status)}.`);
      }
      const decoder = new OfflineAudioContext(1, 1, EDIT_SAMPLE_RATE);
      return decoder.decodeAudioData(await response.arrayBuffer());
    },
    staleTime: Number.POSITIVE_INFINITY,
    structuralSharing: false,
  });

export function uploadEditedTake(
  songId: string,
  wav: ArrayBuffer,
  metadata: TakeMetadata,
  idempotencyKey: string,
  onProgress: (fraction: number) => void,
) {
  const form = new FormData();
  form.append("metadata", JSON.stringify(metadata));
  form.append("file", new Blob([wav], { type: "audio/wav" }), "edited-take.wav");
  return request(takeCreated, {
    method: "POST",
    url: `/songs/${encodeURIComponent(songId)}/takes`,
    data: form,
    timeout: UPLOAD_TIMEOUT_MS,
    headers: { "Idempotency-Key": idempotencyKey },
    onUploadProgress: (event) => {
      if (event.total !== undefined && event.total > 0) {
        onProgress(event.loaded / event.total);
      }
    },
  });
}

export function patchEditedTake(takeId: string, patch: TakePatch) {
  return request(take, {
    method: "PATCH",
    url: takePath(takeId),
    data: patch,
    headers: { "Content-Type": "application/merge-patch+json" },
  });
}
