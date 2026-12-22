import { queryOptions } from "@tanstack/react-query";
import { mix, type Mix } from "@barz/shared";
import { toApiError } from "@/shared/api/api-error";
import { queryKeyRoots } from "@/shared/api/query-keys";
import { request } from "@/shared/api/request";

const FEEDBACK_POLL_MS = 3000;
const NOT_FOUND = 404;

export const songMixKey = (songId: string) => [...queryKeyRoots.mix, "song", songId] as const;

// The mutation that creates a song's mix, so the page and the rail both see one on its way.
export const createMixKey = (songId: string) => [...queryKeyRoots.mix, "create", songId] as const;

// A song without a mix answers 404, which reads as null.
export const songMixQuery = (songId: string) =>
  queryOptions({
    queryKey: songMixKey(songId),
    queryFn: async ({ signal }): Promise<Mix | null> => {
      try {
        return await request(mix, {
          method: "GET",
          url: `/songs/${encodeURIComponent(songId)}/mix`,
          signal,
        });
      } catch (error) {
        if (toApiError(error).status === NOT_FOUND) return null;
        throw error;
      }
    },
    refetchInterval: (query) =>
      query.state.data?.feedback.status === "generating" ? FEEDBACK_POLL_MS : false,
  });
