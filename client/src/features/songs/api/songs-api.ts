import {
  draftSaved,
  draftState,
  historyPage,
  restoreResult,
  songDetail,
  songPage,
  songPatchResult,
  versionDetail,
  versionPage,
  versionSummary,
  type Draft,
  type HistoryType,
  type SongCreateRequest,
  type SongPatchRequest,
  type SongStatus,
} from "@barz/shared";
import { http } from "@/shared/api/http";
import { request } from "@/shared/api/request";

const MERGE_PATCH = { "Content-Type": "application/merge-patch+json" };

const songPath = (songId: string) => `/songs/${encodeURIComponent(songId)}`;

function withSignal(signal?: AbortSignal) {
  return signal === undefined ? {} : { signal };
}

export interface SongListParams {
  readonly status?: readonly SongStatus[];
  readonly archived?: boolean;
  readonly q?: string;
  readonly sort?: "recent" | "created" | "title" | "progress";
  readonly limit?: number;
  readonly cursor?: string | null;
}

export function fetchSongs(params: SongListParams, signal?: AbortSignal) {
  return request(songPage, {
    method: "GET",
    url: "/songs",
    params: {
      ...(params.status === undefined || params.status.length === 0
        ? {}
        : { status: params.status.join(",") }),
      ...(params.archived === true ? { archived: "true" } : {}),
      ...(params.q === undefined || params.q === "" ? {} : { q: params.q }),
      ...(params.sort === undefined ? {} : { sort: params.sort }),
      ...(params.limit === undefined ? {} : { limit: params.limit }),
      ...(params.cursor === undefined || params.cursor === null ? {} : { cursor: params.cursor }),
    },
    ...withSignal(signal),
  });
}

export function createSong(body: SongCreateRequest) {
  return request(songDetail, { method: "POST", url: "/songs", data: body });
}

export function fetchSong(songId: string, signal?: AbortSignal) {
  return request(songDetail, { method: "GET", url: songPath(songId), ...withSignal(signal) });
}

export function updateSong(songId: string, patch: SongPatchRequest) {
  return request(songPatchResult, {
    method: "PATCH",
    url: songPath(songId),
    data: patch,
    headers: MERGE_PATCH,
  });
}

export async function deleteSong(songId: string): Promise<void> {
  await http.delete(songPath(songId));
}

export function copySong(songId: string) {
  return request(songDetail, { method: "POST", url: `${songPath(songId)}/copies` });
}

export function fetchDraft(songId: string, signal?: AbortSignal) {
  return request(draftState, {
    method: "GET",
    url: `${songPath(songId)}/draft`,
    ...withSignal(signal),
  });
}

export function saveDraft(songId: string, baseRevision: number, draft: Draft) {
  return request(draftSaved, {
    method: "PUT",
    url: `${songPath(songId)}/draft`,
    data: { base_revision: baseRevision, draft },
  });
}

export function fetchVersions(songId: string, cursor: string | null, signal?: AbortSignal) {
  return request(versionPage, {
    method: "GET",
    url: `${songPath(songId)}/versions`,
    params: cursor === null ? { limit: 50 } : { limit: 50, cursor },
    ...withSignal(signal),
  });
}

export function fetchVersion(songId: string, versionId: string, signal?: AbortSignal) {
  return request(versionDetail, {
    method: "GET",
    url: `${songPath(songId)}/versions/${encodeURIComponent(versionId)}`,
    ...withSignal(signal),
  });
}

export function createVersion(songId: string, name: string, baseRevision: number) {
  return request(versionSummary, {
    method: "POST",
    url: `${songPath(songId)}/versions`,
    data: { name, base_revision: baseRevision },
  });
}

export function renameVersion(songId: string, versionId: string, name: string | null) {
  return request(versionSummary, {
    method: "PATCH",
    url: `${songPath(songId)}/versions/${encodeURIComponent(versionId)}`,
    data: { name },
    headers: MERGE_PATCH,
  });
}

export async function deleteVersion(songId: string, versionId: string): Promise<void> {
  await http.delete(`${songPath(songId)}/versions/${encodeURIComponent(versionId)}`);
}

export function restoreVersion(songId: string, versionId: string, baseRevision: number) {
  return request(restoreResult, {
    method: "POST",
    url: `${songPath(songId)}/versions/${encodeURIComponent(versionId)}/restore`,
    data: { base_revision: baseRevision },
  });
}

export function fetchHistory(
  songId: string,
  types: readonly HistoryType[],
  cursor: string | null,
  signal?: AbortSignal,
) {
  return request(historyPage, {
    method: "GET",
    url: `${songPath(songId)}/history`,
    params: {
      limit: 20,
      ...(types.length === 0 ? {} : { types: types.join(",") }),
      ...(cursor === null ? {} : { cursor }),
    },
    ...withSignal(signal),
  });
}
