import { useMutation, useQueryClient } from "@tanstack/react-query";
import type { SongDetail, SongPatchRequest } from "@barz/shared";
import { queryKeyRoots } from "@/shared/api/query-keys";
import {
  copySong,
  createSong,
  createVersion,
  deleteSong,
  deleteVersion,
  renameVersion,
  updateSong,
} from "./songs-api";
import { songKeys } from "./songs-keys";

function useSongPatch(songId: string, errorsShownInline: boolean) {
  const queryClient = useQueryClient();
  return useMutation({
    mutationFn: (patch: SongPatchRequest) => updateSong(songId, patch),
    meta: { errorsShownInline },
    onSuccess: async (song) => {
      queryClient.setQueryData<SongDetail>(songKeys.detail(songId), song);
      await Promise.all([
        queryClient.invalidateQueries({ queryKey: songKeys.history(songId, []), exact: false }),
        queryClient.invalidateQueries({ queryKey: [...queryKeyRoots.songs, "list"] }),
        queryClient.invalidateQueries({ queryKey: queryKeyRoots.dashboard }),
      ]);
    },
  });
}

export function useUpdateSong(songId: string) {
  return useSongPatch(songId, false);
}

// The brief sheet shows each field's error beside it instead of a toast.
export function useSaveBrief(songId: string) {
  return useSongPatch(songId, true);
}

export function useCreateSong() {
  const queryClient = useQueryClient();
  return useMutation({
    mutationFn: createSong,
    onSuccess: async (song) => {
      queryClient.setQueryData<SongDetail>(songKeys.detail(song.id), song);
      await Promise.all([
        queryClient.invalidateQueries({ queryKey: [...queryKeyRoots.songs, "list"] }),
        queryClient.invalidateQueries({ queryKey: queryKeyRoots.dashboard }),
      ]);
    },
  });
}

export function useCopySong() {
  const queryClient = useQueryClient();
  return useMutation({
    mutationFn: copySong,
    onSuccess: () =>
      Promise.all([
        queryClient.invalidateQueries({ queryKey: [...queryKeyRoots.songs, "list"] }),
        queryClient.invalidateQueries({ queryKey: queryKeyRoots.dashboard }),
      ]),
  });
}

export function useDeleteSong() {
  const queryClient = useQueryClient();
  return useMutation({
    mutationFn: deleteSong,
    onSuccess: async (_result, songId) => {
      queryClient.removeQueries({ queryKey: songKeys.detail(songId) });
      queryClient.removeQueries({ queryKey: songKeys.draft(songId) });
      await Promise.all([
        queryClient.invalidateQueries({ queryKey: [...queryKeyRoots.songs, "list"] }),
        queryClient.invalidateQueries({ queryKey: queryKeyRoots.dashboard }),
      ]);
    },
  });
}

export function useVersionMutations(songId: string) {
  const queryClient = useQueryClient();
  const refresh = () =>
    Promise.all([
      queryClient.invalidateQueries({ queryKey: songKeys.versions(songId) }),
      queryClient.invalidateQueries({ queryKey: [...queryKeyRoots.songs, "history", songId] }),
    ]);
  return {
    create: useMutation({
      mutationFn: ({ name, baseRevision }: { name: string; baseRevision: number }) =>
        createVersion(songId, name, baseRevision),
      meta: { errorsShownInline: true },
      onSuccess: refresh,
    }),
    rename: useMutation({
      mutationFn: ({ versionId, name }: { versionId: string; name: string | null }) =>
        renameVersion(songId, versionId, name),
      onSuccess: refresh,
    }),
    remove: useMutation({
      mutationFn: (versionId: string) => deleteVersion(songId, versionId),
      onSuccess: refresh,
    }),
  };
}
