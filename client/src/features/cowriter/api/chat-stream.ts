import type { ChatRetryRequest, ChatSendRequest, ChatStreamEvent } from "@barz/shared";
import { ApiError, apiErrorFromResponse, contractError } from "@/shared/api/api-error";
import { clientConfig } from "@/shared/config";
import { createSseParser } from "../lib/sse";

const songPath = (songId: string) => `/songs/${encodeURIComponent(songId)}`;

function transportFailure(signal: AbortSignal, cause: unknown): ApiError {
  return signal.aborted
    ? new ApiError({
        kind: "cancelled",
        status: 0,
        title: "Cancelled",
        detail: "The reply was stopped.",
        code: "cancelled",
        cause,
      })
    : new ApiError({
        kind: "network",
        status: 0,
        title: "Network error",
        detail: "The connection dropped mid-reply. Retry.",
        code: "network_error",
        cause,
      });
}

// The chat reply streams as server-sent events over a POST, which EventSource can't send, so
// this reads the response body directly. Errors found before the stream opens are problems.
async function stream(
  path: string,
  body: object,
  signal: AbortSignal,
  onEvent: (event: ChatStreamEvent) => void,
): Promise<void> {
  let response: Response;
  try {
    response = await fetch(`${clientConfig.apiBaseUrl}${path}`, {
      method: "POST",
      credentials: "include",
      headers: { "Content-Type": "application/json", Accept: "text/event-stream" },
      body: JSON.stringify(body),
      signal,
    });
  } catch (error) {
    throw transportFailure(signal, error);
  }
  if (!response.ok || response.body === null) {
    const problem: unknown = await response.json().catch(() => null);
    throw apiErrorFromResponse(response.status, problem, response.headers.get("retry-after"), null);
  }
  const reader = response.body.pipeThrough(new TextDecoderStream()).getReader();
  const parser = createSseParser();
  try {
    for (;;) {
      const { value, done } = await reader.read();
      if (done) {
        return;
      }
      for (const event of parser.push(value)) {
        onEvent(event);
      }
    }
  } catch (error) {
    if (error instanceof SyntaxError || (error instanceof Error && error.name === "ZodError")) {
      throw contractError(error, response.status);
    }
    throw transportFailure(signal, error);
  }
}

export function sendChatMessage(
  songId: string,
  body: ChatSendRequest,
  signal: AbortSignal,
  onEvent: (event: ChatStreamEvent) => void,
) {
  return stream(`${songPath(songId)}/chat/messages`, body, signal, onEvent);
}

export function retryChatReply(
  songId: string,
  body: ChatRetryRequest,
  signal: AbortSignal,
  onEvent: (event: ChatStreamEvent) => void,
) {
  return stream(`${songPath(songId)}/chat/retry`, body, signal, onEvent);
}
