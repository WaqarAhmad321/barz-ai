import { infiniteQueryOptions } from "@tanstack/react-query";
import { idea, ideaPage, ideaSongStarted, type IdeaCreateRequest } from "@barz/shared";
import { http } from "@/shared/api/http";
import { queryKeyRoots } from "@/shared/api/query-keys";
import { request } from "@/shared/api/request";

const PAGE_SIZE = 30;

const ideaPath = (ideaId: string) => `/ideas/${encodeURIComponent(ideaId)}`;

export const ideaKeys = {
  all: () => queryKeyRoots.ideas,
  list: () => [...queryKeyRoots.ideas, "list"] as const,
};

export function fetchIdeas(cursor: string | null, signal?: AbortSignal) {
  return request(ideaPage, {
    method: "GET",
    url: "/ideas",
    params: { limit: PAGE_SIZE, ...(cursor === null ? {} : { cursor }) },
    ...(signal === undefined ? {} : { signal }),
  });
}

export function createIdea(body: IdeaCreateRequest) {
  return request(idea, { method: "POST", url: "/ideas", data: body });
}

export async function deleteIdea(ideaId: string): Promise<void> {
  await http.delete(ideaPath(ideaId));
}

export function startSongFromIdea(ideaId: string) {
  return request(ideaSongStarted, { method: "POST", url: `${ideaPath(ideaId)}/song` });
}

export const ideasQuery = infiniteQueryOptions({
  queryKey: ideaKeys.list(),
  queryFn: ({ pageParam, signal }) => fetchIdeas(pageParam, signal),
  initialPageParam: null as string | null,
  getNextPageParam: (page) => page.next_cursor,
});
