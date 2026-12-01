import { useQueryClient } from "@tanstack/react-query";
import { useEffect, useRef, useState } from "react";
import type { ChatMessage, ChatStreamEvent } from "@barz/shared";
import { toApiError } from "@/shared/api/api-error";
import { messageForError } from "@/shared/api/error-message";
import {
  applyEvent,
  failTurn,
  isRunning,
  startTurn,
  type LiveTurn,
  type TurnError,
} from "../lib/live-turn";
import { retryChatReply, sendChatMessage } from "./chat-stream";
import { stopReply } from "./cowriter-api";
import { cowriterKeys, suggestionQuery } from "./cowriter-keys";

type Stream = (signal: AbortSignal, onEvent: (event: ChatStreamEvent) => void) => Promise<void>;

// One reply at a time per song: the live turn while it streams, then the history query takes
// over. A failure before the stream opens (budget, busy, offline) is kept to show by the composer.
export function useChat(songId: string) {
  const queryClient = useQueryClient();
  const [turn, setTurn] = useState<LiveTurn | null>(null);
  const [failure, setFailure] = useState<TurnError | null>(null);
  const [announcement, setAnnouncement] = useState("");
  const abortRef = useRef<AbortController | null>(null);

  useEffect(
    () => () => {
      abortRef.current?.abort();
    },
    [],
  );

  async function settle(final: LiveTurn): Promise<void> {
    for (const suggestion of final.suggestions) {
      queryClient.setQueryData(suggestionQuery(songId, suggestion.id).queryKey, suggestion);
    }
    await Promise.all([
      queryClient.invalidateQueries({ queryKey: cowriterKeys.messages(songId) }),
      queryClient.invalidateQueries({ queryKey: cowriterKeys.suggestions(songId) }),
      queryClient.invalidateQueries({ queryKey: cowriterKeys.usage() }),
    ]);
  }

  async function run(stream: Stream, sentText: string, onStarted?: () => void): Promise<void> {
    const controller = new AbortController();
    abortRef.current = controller;
    setFailure(null);
    let current = startTurn(sentText);
    setTurn(current);
    try {
      await stream(controller.signal, (event) => {
        current = applyEvent(current, event);
        setTurn(current);
        if (event.event === "start") {
          onStarted?.();
        }
      });
    } catch (error) {
      const apiError = toApiError(error);
      current = failTurn(current, {
        code: apiError.code ?? "request_failed",
        detail: messageForError(apiError),
      });
    }
    if (current.user_message === null) {
      setFailure(current.error);
      setTurn(null);
      return;
    }
    await settle(current);
    setTurn(null);
    setAnnouncement(
      current.phase === "finished" ? "Co-writer replied" : "The co-writer's reply failed",
    );
  }

  return {
    turn,
    failure,
    announcement,
    running: isRunning(turn),
    clearFailure: () => {
      setFailure(null);
    },
    send: (text: string, selection: ChatMessage["selection"], onStarted?: () => void) =>
      run(
        (signal, onEvent) =>
          sendChatMessage(
            songId,
            { text, ...(selection === null ? {} : { selection }) },
            signal,
            onEvent,
          ),
        text,
        onStarted,
      ),
    retry: (messageId: string) =>
      run(
        (signal, onEvent) => retryChatReply(songId, { message_id: messageId }, signal, onEvent),
        "",
      ),
    // The server ends the stream with done (stopped); if it can't be reached, drop the stream.
    stop: async () => {
      try {
        await stopReply(songId);
      } catch {
        abortRef.current?.abort();
      }
    },
  };
}
