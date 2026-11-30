import {
  acceptResult,
  aiUsage,
  chatMessagePage,
  suggestion,
  suggestionPage,
  type AcceptRequest,
  type RejectRequest,
  type SuggestionKind,
  type SuggestionStatus,
  type ToolRunRequest,
} from "@barz/shared";
import { http } from "@/shared/api/http";
import { request } from "@/shared/api/request";

const songPath = (songId: string) => `/songs/${encodeURIComponent(songId)}`;
const suggestionPath = (songId: string, suggestionId: string) =>
  `${songPath(songId)}/suggestions/${encodeURIComponent(suggestionId)}`;

function withSignal(signal?: AbortSignal) {
  return signal === undefined ? {} : { signal };
}

// AI calls wait on Claude; the shared 20 s timeout would cut a long tool run short.
const AI_TIMEOUT_MS = 120_000;

export const MESSAGES_PAGE_SIZE = 20;

export function fetchUsage(signal?: AbortSignal) {
  return request(aiUsage, { method: "GET", url: "/ai/usage", ...withSignal(signal) });
}

export function fetchMessages(songId: string, cursor: string | null, signal?: AbortSignal) {
  return request(chatMessagePage, {
    method: "GET",
    url: `${songPath(songId)}/chat/messages`,
    params: { limit: MESSAGES_PAGE_SIZE, ...(cursor === null ? {} : { cursor }) },
    ...withSignal(signal),
  });
}

export async function clearChat(songId: string): Promise<void> {
  await http.delete(`${songPath(songId)}/chat/messages`);
}

export async function stopReply(songId: string): Promise<void> {
  await http.post(`${songPath(songId)}/chat/stop`);
}

export interface SuggestionFilter {
  readonly status?: SuggestionStatus;
  readonly kind?: SuggestionKind;
}

export function fetchSuggestions(
  songId: string,
  filter: SuggestionFilter,
  cursor: string | null,
  signal?: AbortSignal,
) {
  return request(suggestionPage, {
    method: "GET",
    url: `${songPath(songId)}/suggestions`,
    params: { ...filter, limit: MESSAGES_PAGE_SIZE, ...(cursor === null ? {} : { cursor }) },
    ...withSignal(signal),
  });
}

export function fetchSuggestion(songId: string, suggestionId: string, signal?: AbortSignal) {
  return request(suggestion, {
    method: "GET",
    url: suggestionPath(songId, suggestionId),
    ...withSignal(signal),
  });
}

export function runTool(songId: string, body: ToolRunRequest, signal?: AbortSignal) {
  return request(suggestion, {
    method: "POST",
    url: `${songPath(songId)}/suggestions`,
    data: body,
    timeout: AI_TIMEOUT_MS,
    ...withSignal(signal),
  });
}

export function acceptSuggestion(songId: string, suggestionId: string, body: AcceptRequest) {
  return request(acceptResult, {
    method: "POST",
    url: `${suggestionPath(songId, suggestionId)}/accept`,
    data: body,
  });
}

export function rejectSuggestion(songId: string, suggestionId: string, body: RejectRequest) {
  return request(suggestion, {
    method: "POST",
    url: `${suggestionPath(songId, suggestionId)}/reject`,
    data: body,
  });
}
