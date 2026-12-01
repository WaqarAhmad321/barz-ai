import { infiniteQueryOptions, queryOptions } from "@tanstack/react-query";
import {
  dashboardSummary,
  songDetail,
  songPatchResult,
  type SongCreateRequest,
  type SongPatchRequest,
  type SongStatus,
  songPage,
} from "@barz/shared";
import { http } from "@/shared/api/http";
import { queryKeyRoots } from "@/shared/api/query-keys";
import { request } from "@/shared/api/request";

export type LibrarySort = "recent" | "created" | "title" | "progress";

export interface LibraryParams {
  readonly q: string;
  readonly status: readonly SongStatus[];
  readonly sort: LibrarySort;
  readonly archived: boolean;
}

const songPath = (songId: string) => `/songs/${encodeURIComponent(songId)}`;
const LIBRARY_PAGE = 24;

export function fetchSummary(signal?: AbortSignal) {
  return request(dashboardSummary, {
    method: "GET",
    url: "/dashboard",
    ...(signal === undefined ? {} : { signal }),
  });
}

export function fetchLibrary(params: LibraryParams, cursor: string | null, signal?: AbortSignal) {
  return request(songPage, {
    method: "GET",
    url: "/songs",
    params: {
      limit: LIBRARY_PAGE,
      sort: params.sort,
      ...(params.q.length >= 2 ? { q: params.q } : {}),
      ...(params.status.length > 0 ? { status: params.status.join(",") } : {}),
      ...(params.archived ? { archived: "true" } : {}),
      ...(cursor === null ? {} : { cursor }),
    },
    ...(signal === undefined ? {} : { signal }),
  });
}

export function createSong(body: SongCreateRequest) {
  return request(songDetail, { method: "POST", url: "/songs", data: body });
}

export function updateSong(songId: string, patch: SongPatchRequest) {
  return request(songPatchResult, {
    method: "PATCH",
    url: songPath(songId),
    data: patch,
    headers: { "Content-Type": "application/merge-patch+json" },
  });
}

export function copySong(songId: string) {
  return request(songDetail, { method: "POST", url: `${songPath(songId)}/copies` });
}

export async function deleteSong(songId: string): Promise<void> {
  await http.delete(songPath(songId));
}

export const summaryQuery = queryOptions({
  queryKey: [...queryKeyRoots.dashboard, "summary"],
  queryFn: ({ signal }) => fetchSummary(signal),
});

// Same key shape as the songs feature's list, so song changes anywhere refresh it.
export const libraryQuery = (params: LibraryParams) =>
  infiniteQueryOptions({
    queryKey: [...queryKeyRoots.songs, "list", params],
    queryFn: ({ pageParam, signal }) => fetchLibrary(params, pageParam, signal),
    initialPageParam: null as string | null,
    getNextPageParam: (page) => page.next_cursor,
  });
