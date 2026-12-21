import { queryOptions } from "@tanstack/react-query";
import { z } from "zod";
import {
  beatDetail,
  jobAccepted,
  mix,
  mixPresets,
  render,
  renderPage,
  renderQueued,
  songPatchResult,
  takePage,
  userPreset,
  userPresetList,
  type Mix,
  type MixPatch,
  type Render,
  type RenderRequest,
  type TrackPatch,
  type UserPresetCreateRequest,
} from "@barz/shared";
import { toApiError } from "@/shared/api/api-error";
import { queryKeyRoots } from "@/shared/api/query-keys";
import { request } from "@/shared/api/request";

const POLL_MS = 1500;
const LATEST_MIXES = 5;
// Enough mix renders that previews made since the last full mix don't push it off the page.
const RECENT_MIXES = 50;
const NOT_FOUND = 404;
const MERGE_PATCH = { "Content-Type": "application/merge-patch+json" };

const songPath = (songId: string) => `/songs/${encodeURIComponent(songId)}/mix`;
const renderPath = (renderId: string) => `/renders/${encodeURIComponent(renderId)}`;
const ifMatch = (revision: number) => ({ "If-Match": `"${String(revision)}"` });

export const mixKeys = {
  all: () => queryKeyRoots.mix,
  presets: () => [...queryKeyRoots.mix, "presets"] as const,
  userPresets: () => [...queryKeyRoots.mix, "user-presets"] as const,
  mix: (songId: string) => [...queryKeyRoots.mix, "song", songId] as const,
  render: (renderId: string) => [...queryKeyRoots.mix, "render", renderId] as const,
  masters: (songId: string) => [...queryKeyRoots.mix, "masters", songId] as const,
  latestMix: (songId: string) => [...queryKeyRoots.mix, "latest-mix", songId] as const,
  recentMixes: (songId: string) => [...queryKeyRoots.mix, "recent-mixes", songId] as const,
  takes: (songId: string) => [...queryKeyRoots.mix, "takes", songId] as const,
};

// The beat detail shares the beats feature's key, so both use one cache entry.
const beatKey = (beatId: string) => [...queryKeyRoots.beats, "detail", beatId] as const;

export const mixBeatQuery = (beatId: string) =>
  queryOptions({
    queryKey: beatKey(beatId),
    queryFn: ({ signal }) =>
      request(beatDetail, { method: "GET", url: `/beats/${encodeURIComponent(beatId)}`, signal }),
  });

// The song's takes, for track names and waveforms.
export const songTakesQuery = (songId: string) =>
  queryOptions({
    queryKey: mixKeys.takes(songId),
    queryFn: ({ signal }) =>
      request(takePage, {
        method: "GET",
        url: `/songs/${encodeURIComponent(songId)}/takes`,
        params: { limit: 100 },
        signal,
      }),
  });

export const presetsQuery = () =>
  queryOptions({
    queryKey: mixKeys.presets(),
    queryFn: ({ signal }) => request(mixPresets, { method: "GET", url: "/mix/presets", signal }),
    staleTime: Number.POSITIVE_INFINITY,
  });

export const userPresetsQuery = () =>
  queryOptions({
    queryKey: mixKeys.userPresets(),
    queryFn: ({ signal }) =>
      request(userPresetList, { method: "GET", url: "/mix/user-presets", signal }),
  });

export function createUserPreset(body: UserPresetCreateRequest) {
  return request(userPreset, { method: "POST", url: "/mix/user-presets", data: body });
}

export async function deleteUserPreset(userPresetId: string): Promise<void> {
  await request(z.unknown(), {
    method: "DELETE",
    url: `/mix/user-presets/${encodeURIComponent(userPresetId)}`,
  });
}

export function applyUserPreset(
  songId: string,
  revision: number,
  trackId: string,
  userPresetId: string,
) {
  return request(mix, {
    method: "POST",
    url: `${songPath(songId)}/tracks/${encodeURIComponent(trackId)}/apply-preset`,
    data: { user_preset_id: userPresetId },
    headers: ifMatch(revision),
  });
}

// A song without a mix answers 404, which the mixer shows as "Mix this song".
export const mixQuery = (songId: string) =>
  queryOptions({
    queryKey: mixKeys.mix(songId),
    queryFn: async ({ signal }): Promise<Mix | null> => {
      try {
        return await request(mix, { method: "GET", url: songPath(songId), signal });
      } catch (error) {
        if (toApiError(error).status === NOT_FOUND) return null;
        throw error;
      }
    },
    refetchInterval: (query) =>
      query.state.data?.feedback.status === "generating" ? POLL_MS * 2 : false,
  });

function settling(item: Pick<Render, "status"> | undefined): boolean {
  return item?.status === "queued" || item?.status === "running";
}

export const renderQuery = (renderId: string) =>
  queryOptions({
    queryKey: mixKeys.render(renderId),
    queryFn: ({ signal }) => request(render, { method: "GET", url: renderPath(renderId), signal }),
    refetchInterval: (query) => (settling(query.state.data) ? POLL_MS : false),
  });

export const mastersQuery = (songId: string) =>
  queryOptions({
    queryKey: mixKeys.masters(songId),
    queryFn: ({ signal }) =>
      request(renderPage, {
        method: "GET",
        url: `${songPath(songId)}/renders`,
        params: { kind: "master", limit: 20 },
        signal,
      }),
    refetchInterval: (query) =>
      query.state.data?.items.some((item) => settling(item)) === true ? POLL_MS : false,
  });

// The newest ready full mixes (processed and before), for the console's loudness readout after a
// reload.
export const latestMixQuery = (songId: string) =>
  queryOptions({
    queryKey: mixKeys.latestMix(songId),
    queryFn: ({ signal }) =>
      request(renderPage, {
        method: "GET",
        url: `${songPath(songId)}/renders`,
        params: { kind: "mix", limit: LATEST_MIXES },
        signal,
      }),
  });

// Recent mix renders, newest first, for the Release page's "before": the last full mix.
export const recentMixesQuery = (songId: string) =>
  queryOptions({
    queryKey: mixKeys.recentMixes(songId),
    queryFn: ({ signal }) =>
      request(renderPage, {
        method: "GET",
        url: `${songPath(songId)}/renders`,
        params: { kind: "mix", limit: RECENT_MIXES },
        signal,
      }),
  });

// Release marks the song finished through the songs endpoint; the server saves the "Finished"
// version (songs FR-SONG-03).
export function markSongFinished(songId: string) {
  return request(songPatchResult, {
    method: "PATCH",
    url: `/songs/${encodeURIComponent(songId)}`,
    data: { status: "finished" },
    headers: MERGE_PATCH,
  });
}

export function createMix(songId: string) {
  return request(mix, { method: "POST", url: songPath(songId), data: {} });
}

export function patchMix(songId: string, revision: number, patch: MixPatch) {
  return request(mix, {
    method: "PATCH",
    url: songPath(songId),
    data: JSON.stringify(patch),
    headers: { ...MERGE_PATCH, ...ifMatch(revision) },
  });
}

export function patchTrack(songId: string, revision: number, trackId: string, patch: TrackPatch) {
  return request(mix, {
    method: "PATCH",
    url: `${songPath(songId)}/tracks/${encodeURIComponent(trackId)}`,
    data: JSON.stringify(patch),
    headers: { ...MERGE_PATCH, ...ifMatch(revision) },
  });
}

export async function removeTrack(songId: string, revision: number, trackId: string) {
  await request(z.unknown(), {
    method: "DELETE",
    url: `${songPath(songId)}/tracks/${encodeURIComponent(trackId)}`,
    headers: ifMatch(revision),
  });
}

export function rerunAuto(songId: string, revision: number, trackId: string) {
  return request(mix, {
    method: "POST",
    url: `${songPath(songId)}/tracks/${encodeURIComponent(trackId)}/auto`,
    data: {},
    headers: ifMatch(revision),
  });
}

export function restoreMaster(songId: string, revision: number, renderId: string) {
  return request(mix, {
    method: "POST",
    url: `${songPath(songId)}/restore`,
    data: { render_id: renderId },
    headers: ifMatch(revision),
  });
}

// A cache hit answers with the render; otherwise the queued render comes with its job.
export async function requestRender(songId: string, body: RenderRequest): Promise<Render> {
  const answer = await request(z.union([renderQueued, render]), {
    method: "POST",
    url: `${songPath(songId)}/renders`,
    data: body,
  });
  return "job" in answer ? answer.render : answer;
}

export function requestFeedback(songId: string) {
  return request(jobAccepted, { method: "POST", url: `${songPath(songId)}/feedback`, data: {} });
}

export function setKeep(renderId: string, keep: boolean) {
  return request(render, { method: "PATCH", url: renderPath(renderId), data: { keep } });
}

export async function deleteRender(renderId: string) {
  await request(z.unknown(), { method: "DELETE", url: renderPath(renderId) });
}

export function downloadUrl(apiBaseUrl: string, renderId: string): string {
  return `${apiBaseUrl}${renderPath(renderId)}/download`;
}
