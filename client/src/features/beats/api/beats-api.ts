import {
  aiRankedBeatList,
  beat,
  beatAnalysisState,
  beatDetail,
  beatMatchList,
  beatPage,
  beatTagList,
  beatUploaded,
  jobAccepted,
  type BeatPatch,
} from "@barz/shared";
import { http } from "@/shared/api/http";
import { request } from "@/shared/api/request";
import { peaksDocument } from "@/shared/audio/peaks";
import { clientConfig } from "@/shared/config";

const MERGE_PATCH = { "Content-Type": "application/merge-patch+json" };
// Uploads and AI ranking can take longer than the shared 20 s timeout.
const LONG_TIMEOUT_MS = 10 * 60_000;

const beatPath = (beatId: string) => `/beats/${encodeURIComponent(beatId)}`;

function withSignal(signal?: AbortSignal) {
  return signal === undefined ? {} : { signal };
}

// Where the browser streams a stored file from (Range requests work for audio).
export function fileUrl(fileId: string): string {
  return `${clientConfig.apiBaseUrl}/files/${encodeURIComponent(fileId)}`;
}

export type BeatListParams = Readonly<Record<string, string>>;

export function fetchBeats(params: BeatListParams, cursor: string | null, signal?: AbortSignal) {
  return request(beatPage, {
    method: "GET",
    url: "/beats",
    params: { ...params, ...(cursor === null ? {} : { cursor }) },
    ...withSignal(signal),
  });
}

export function fetchBeat(beatId: string, signal?: AbortSignal) {
  return request(beatDetail, { method: "GET", url: beatPath(beatId), ...withSignal(signal) });
}

export function fetchBeatTags(signal?: AbortSignal) {
  return request(beatTagList, { method: "GET", url: "/beats/tags", ...withSignal(signal) });
}

export function fetchBeatAnalysis(beatId: string, signal?: AbortSignal) {
  return request(beatAnalysisState, {
    method: "GET",
    url: `${beatPath(beatId)}/analysis`,
    ...withSignal(signal),
  });
}

export function fetchPeaks(fileId: string, signal?: AbortSignal) {
  return request(peaksDocument, {
    method: "GET",
    url: `/files/${encodeURIComponent(fileId)}`,
    ...withSignal(signal),
  });
}

export function uploadBeat(
  file: File,
  onProgress: (fraction: number) => void,
  signal: AbortSignal,
) {
  const form = new FormData();
  form.append("file", file);
  return request(beatUploaded, {
    method: "POST",
    url: "/beats",
    data: form,
    timeout: LONG_TIMEOUT_MS,
    signal,
    onUploadProgress: (event) => {
      if (event.total !== undefined && event.total > 0) {
        onProgress(event.loaded / event.total);
      }
    },
  });
}

export function patchBeat(beatId: string, patch: BeatPatch) {
  return request(beat, {
    method: "PATCH",
    url: beatPath(beatId),
    data: patch,
    headers: MERGE_PATCH,
  });
}

export async function deleteBeat(beatId: string): Promise<void> {
  await http.delete(beatPath(beatId));
}

export function retryProcessing(beatId: string) {
  return request(jobAccepted, { method: "POST", url: `${beatPath(beatId)}/processing` });
}

export function rerunAnalysis(beatId: string) {
  return request(jobAccepted, { method: "POST", url: `${beatPath(beatId)}/analysis` });
}

export function fetchMatches(songId: string, signal?: AbortSignal) {
  return request(beatMatchList, {
    method: "GET",
    url: `/songs/${encodeURIComponent(songId)}/beat-matches`,
    params: { limit: 10 },
    ...withSignal(signal),
  });
}

export function rankWithAi(songId: string) {
  return request(aiRankedBeatList, {
    method: "POST",
    url: `/songs/${encodeURIComponent(songId)}/beat-matches/ai-rank`,
    timeout: LONG_TIMEOUT_MS,
  });
}
