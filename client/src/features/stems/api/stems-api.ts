import { queryOptions } from "@tanstack/react-query";
import {
  beatDetail,
  job,
  jobAccepted,
  stemSplitCreated,
  stemSplitPage,
  takePage,
} from "@barz/shared";
import { queryKeyRoots } from "@/shared/api/query-keys";
import { http } from "@/shared/api/http";
import { request } from "@/shared/api/request";
import { JobFailedError, isWorking } from "../lib/stems";

const LIST_LIMIT = 100;
const SPLIT_POLL_MS = 3000;
const JOB_POLL_MS = 1500;
const BEAT_POLL_MS = 3000;
const UPLOAD_TIMEOUT_MS = 10 * 60_000;

const splitPath = (splitId: string) => `/stem-splits/${encodeURIComponent(splitId)}`;

export const stemsKeys = {
  all: queryKeyRoots.stems,
  tray: () => [...queryKeyRoots.stems, "tray"] as const,
  // Under the recordings feature's per-song list key, so a kept, deleted or cleaned take shows.
  songTakes: (songId: string) => [...queryKeyRoots.takes, "list", songId, "stems"] as const,
  // The beats feature reads a beat under this key too, so its own updates refresh the link.
  beat: (beatId: string) => [...queryKeyRoots.beats, "detail", beatId] as const,
};

export function splitsQuery() {
  return queryOptions({
    queryKey: stemsKeys.tray(),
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

export function songTakesQuery(songId: string) {
  return queryOptions({
    queryKey: stemsKeys.songTakes(songId),
    queryFn: ({ signal }) =>
      request(takePage, {
        method: "GET",
        url: `/songs/${encodeURIComponent(songId)}/takes`,
        params: { limit: LIST_LIMIT },
        signal,
      }),
  });
}

export function uploadSplit(file: File, onProgress: (fraction: number) => void) {
  const form = new FormData();
  form.append("file", file);
  return request(stemSplitCreated, {
    method: "POST",
    url: "/stem-splits",
    data: form,
    timeout: UPLOAD_TIMEOUT_MS,
    onUploadProgress: (event) => {
      if (event.total !== undefined && event.total > 0) {
        onProgress(event.loaded / event.total);
      }
    },
  });
}

export function splitTake(takeId: string) {
  return request(stemSplitCreated, {
    method: "POST",
    url: "/stem-splits/from-take",
    data: { take_id: takeId },
  });
}

export async function deleteSplit(splitId: string): Promise<void> {
  await http.delete(splitPath(splitId));
}

export function makeBeat(splitId: string) {
  return request(jobAccepted, { method: "POST", url: `${splitPath(splitId)}/beat`, data: {} });
}

export function cleanTake(splitId: string) {
  return request(jobAccepted, { method: "POST", url: `${splitPath(splitId)}/cleaned-take` });
}

const JOB_WAIT_MS = 10 * 60_000;

function pause(ms: number): Promise<void> {
  return new Promise((resolve) => {
    window.setTimeout(resolve, ms);
  });
}

// Polls a job until it ends; a failed or cancelled job rejects with its error code.
export async function waitForJob(jobId: string): Promise<void> {
  const deadline = Date.now() + JOB_WAIT_MS;
  while (Date.now() < deadline) {
    const current = await request(job, {
      method: "GET",
      url: `/jobs/${encodeURIComponent(jobId)}`,
    });
    if (current.status === "succeeded") {
      return;
    }
    if (current.status === "failed" || current.status === "cancelled") {
      throw new JobFailedError(current.error?.code ?? "job_failed");
    }
    await pause(JOB_POLL_MS);
  }
  throw new JobFailedError("job_timeout");
}

export function beatQuery(beatId: string) {
  return queryOptions({
    queryKey: stemsKeys.beat(beatId),
    queryFn: ({ signal }) =>
      request(beatDetail, { method: "GET", url: `/beats/${encodeURIComponent(beatId)}`, signal }),
    refetchInterval: (query) => (query.state.data?.status === "processing" ? BEAT_POLL_MS : false),
  });
}
