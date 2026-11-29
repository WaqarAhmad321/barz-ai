import { useMutation, useQueryClient } from "@tanstack/react-query";
import { useNavigate } from "react-router";
import { ApiError } from "@/shared/api/api-error";
import { messageForError } from "@/shared/api/error-message";
import { queryKeyRoots } from "@/shared/api/query-keys";
import { NEW_SONG_STATE } from "@/shared/studio/new-song";
import { createSong } from "../api/dashboard-api";

export function useQuickCreate() {
  const navigate = useNavigate();
  const queryClient = useQueryClient();
  return useMutation({
    mutationFn: ({ theme, title }: { theme: string; title: string }) =>
      createSong({
        ...(title.trim() === "" ? {} : { title: title.trim() }),
        ...(theme.trim() === "" ? {} : { brief: { theme: theme.trim() } }),
      }),
    meta: { errorsShownInline: true },
    onSuccess: async (song) => {
      await Promise.all([
        queryClient.invalidateQueries({ queryKey: queryKeyRoots.dashboard }),
        queryClient.invalidateQueries({ queryKey: [...queryKeyRoots.songs, "list"] }),
      ]);
      await navigate(`/songs/${song.id}/write`, { state: NEW_SONG_STATE });
    },
  });
}

export function createErrorText(error: Error | null): string | null {
  if (error === null) {
    return null;
  }
  if (error instanceof ApiError && error.code === "song_limit_reached") {
    return "Your studio is full at 500 songs. Archive or delete songs you no longer need.";
  }
  return error instanceof ApiError ? messageForError(error) : "Couldn't create the song.";
}
