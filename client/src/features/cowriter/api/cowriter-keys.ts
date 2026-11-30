import { infiniteQueryOptions, queryOptions } from "@tanstack/react-query";
import { queryKeyRoots } from "@/shared/api/query-keys";
import {
  fetchMessages,
  fetchSuggestion,
  fetchSuggestions,
  fetchUsage,
  type SuggestionFilter,
} from "./cowriter-api";

export const cowriterKeys = {
  all: () => queryKeyRoots.ai,
  usage: () => [...queryKeyRoots.ai, "usage"] as const,
  messages: (songId: string) => [...queryKeyRoots.ai, "messages", songId] as const,
  suggestions: (songId: string) => [...queryKeyRoots.ai, "suggestions", songId] as const,
  suggestionList: (songId: string, filter: SuggestionFilter) =>
    [...queryKeyRoots.ai, "suggestions", songId, "list", filter] as const,
  suggestion: (songId: string, suggestionId: string) =>
    [...queryKeyRoots.ai, "suggestions", songId, "detail", suggestionId] as const,
};

export const usageQuery = () =>
  queryOptions({
    queryKey: cowriterKeys.usage(),
    queryFn: ({ signal }) => fetchUsage(signal),
  });

export const messagesQuery = (songId: string) =>
  infiniteQueryOptions({
    queryKey: cowriterKeys.messages(songId),
    queryFn: ({ pageParam, signal }) => fetchMessages(songId, pageParam, signal),
    initialPageParam: null as string | null,
    getNextPageParam: (page) => page.next_cursor,
  });

export const suggestionListQuery = (songId: string, filter: SuggestionFilter) =>
  infiniteQueryOptions({
    queryKey: cowriterKeys.suggestionList(songId, filter),
    queryFn: ({ pageParam, signal }) => fetchSuggestions(songId, filter, pageParam, signal),
    initialPageParam: null as string | null,
    getNextPageParam: (page) => page.next_cursor,
  });

export const suggestionQuery = (songId: string, suggestionId: string) =>
  queryOptions({
    queryKey: cowriterKeys.suggestion(songId, suggestionId),
    queryFn: ({ signal }) => fetchSuggestion(songId, suggestionId, signal),
  });
