import { useQueryClient } from "@tanstack/react-query";
import { useEffect, useRef, useState } from "react";
import type { Suggestion, ToolRunRequest } from "@barz/shared";
import { toApiError } from "@/shared/api/api-error";
import { messageForError } from "@/shared/api/error-message";
import { useStudio } from "@/shared/studio/studio-context";
import {
  applyWriterEvent,
  failWriterRun,
  isWriterRunning,
  startWriterRun,
  stopWriterRun,
  type WriterRunState,
} from "../lib/writer-run";
import { runWriterTool } from "./chat-stream";
import { cowriterKeys, suggestionQuery } from "./cowriter-keys";

// One streamed verse, hook or chorus at a time: the live stages while the loop runs, then the
// stored suggestion. Stop aborts the request, which ends the loop on the server.
export function useWriterRun(onDone: (suggestion: Suggestion) => void) {
  const studio = useStudio();
  const queryClient = useQueryClient();
  const songId = studio.song_id;
  const [state, setState] = useState<WriterRunState | null>(null);
  const abortRef = useRef<AbortController | null>(null);
  const mountedRef = useRef(true);

  useEffect(() => {
    mountedRef.current = true;
    return () => {
      mountedRef.current = false;
      abortRef.current?.abort();
    };
  }, []);

  async function start(request: ToolRunRequest): Promise<void> {
    if (abortRef.current !== null) {
      return;
    }
    const controller = new AbortController();
    abortRef.current = controller;
    let current = startWriterRun();
    setState(current);
    try {
      await studio.flushDraft();
      await runWriterTool(songId, request, controller.signal, (event) => {
        current = applyWriterEvent(current, event);
        if (mountedRef.current) {
          setState(current);
        }
      });
      if (current.phase === "running") {
        current = failWriterRun(current, "The stream ended before a result came back. Try again.");
      }
    } catch (error) {
      const apiError = toApiError(error);
      current =
        apiError.kind === "cancelled"
          ? stopWriterRun(current)
          : failWriterRun(current, messageForError(apiError));
    } finally {
      abortRef.current = null;
    }
    const finished = current.suggestion;
    if (finished !== null) {
      queryClient.setQueryData(suggestionQuery(songId, finished.id).queryKey, finished);
    }
    await Promise.all([
      queryClient.invalidateQueries({ queryKey: cowriterKeys.suggestions(songId), exact: false }),
      queryClient.invalidateQueries({ queryKey: cowriterKeys.usage() }),
    ]);
    if (!mountedRef.current) {
      return;
    }
    setState(current);
    if (finished !== null) {
      onDone(finished);
    }
  }

  return {
    state,
    running: isWriterRunning(state),
    start,
    stop: () => {
      abortRef.current?.abort();
    },
    dismiss: () => {
      setState(null);
    },
  };
}
