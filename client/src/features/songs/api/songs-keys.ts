import { infiniteQueryOptions, queryOptions } from "@tanstack/react-query";
import type { HistoryType } from "@barz/shared";
import { queryKeyRoots } from "@/shared/api/query-keys";
import {
  fetchDraft,
  fetchHistory,
  fetchSong,
  fetchSongs,
  fetchVersion,
  fetchVersions,
  type SongListParams,
} from "./songs-api";

export const songKeys = {
  all: () => queryKeyRoots.songs,
  list: (params: SongListParams) => [...queryKeyRoots.songs, "list", params] as const,
  detail: (songId: string) => [...queryKeyRoots.songs, "detail", songId] as const,
  draft: (songId: string) => [...queryKeyRoots.songs, "draft", songId] as const,
  versions: (songId: string) => [...queryKeyRoots.songs, "versions", songId] as const,
  version: (songId: string, versionId: string) =>
    [...queryKeyRoots.songs, "version", songId, versionId] as const,
  history: (songId: string, types: readonly HistoryType[]) =>
    [...queryKeyRoots.songs, "history", songId, types] as const,
};

export const songListQuery = (params: SongListParams) =>
  infiniteQueryOptions({
    queryKey: songKeys.list(params),
    queryFn: ({ pageParam, signal }) => fetchSongs({ ...params, cursor: pageParam }, signal),
    initialPageParam: null as string | null,
    getNextPageParam: (page) => page.next_cursor,
  });

export const songQuery = (songId: string) =>
  queryOptions({
    queryKey: songKeys.detail(songId),
    queryFn: ({ signal }) => fetchSong(songId, signal),
  });

// The editor owns the draft once loaded; refetches never overwrite unsaved text.
export const draftQuery = (songId: string) =>
  queryOptions({
    queryKey: songKeys.draft(songId),
    queryFn: ({ signal }) => fetchDraft(songId, signal),
    staleTime: Infinity,
    refetchOnWindowFocus: false,
  });

export const versionsQuery = (songId: string) =>
  infiniteQueryOptions({
    queryKey: songKeys.versions(songId),
    queryFn: ({ pageParam, signal }) => fetchVersions(songId, pageParam, signal),
    initialPageParam: null as string | null,
    getNextPageParam: (page) => page.next_cursor,
  });

export const versionQuery = (songId: string, versionId: string) =>
  queryOptions({
    queryKey: songKeys.version(songId, versionId),
    queryFn: ({ signal }) => fetchVersion(songId, versionId, signal),
    staleTime: Infinity,
  });

export const historyQuery = (songId: string, types: readonly HistoryType[]) =>
  infiniteQueryOptions({
    queryKey: songKeys.history(songId, types),
    queryFn: ({ pageParam, signal }) => fetchHistory(songId, types, pageParam, signal),
    initialPageParam: null as string | null,
    getNextPageParam: (page) => page.next_cursor,
  });
