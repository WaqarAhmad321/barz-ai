import { useMutation, useQueryClient } from "@tanstack/react-query";
import type { RejectRequest, Suggestion, ToolRunRequest } from "@barz/shared";
import { useStudio } from "@/shared/studio/studio-context";
import { acceptSuggestion, rejectSuggestion, runTool } from "./cowriter-api";
import { cowriterKeys, suggestionQuery } from "./cowriter-keys";

export interface AcceptInput {
  readonly suggestion: Suggestion;
  readonly direction_index: number;
  readonly edited_lines?: readonly string[];
}

// The server reads the stored draft, so every tool run and accept saves pending edits first.
export function useSuggestionActions() {
  const studio = useStudio();
  const queryClient = useQueryClient();
  const songId = studio.song_id;

  function remember(suggestion: Suggestion) {
    queryClient.setQueryData(suggestionQuery(songId, suggestion.id).queryKey, suggestion);
    return Promise.all([
      queryClient.invalidateQueries({ queryKey: cowriterKeys.suggestions(songId), exact: false }),
      queryClient.invalidateQueries({ queryKey: cowriterKeys.usage() }),
    ]);
  }

  const run = useMutation({
    mutationFn: async (request: ToolRunRequest) => {
      await studio.flushDraft();
      return runTool(songId, request);
    },
    onSuccess: (suggestion) => remember(suggestion),
  });

  const accept = useMutation({
    mutationFn: async ({ suggestion, direction_index, edited_lines }: AcceptInput) => {
      const { revision } = await studio.flushDraft();
      return acceptSuggestion(songId, suggestion.id, {
        direction_index,
        expected_revision: revision,
        ...(edited_lines === undefined ? {} : { edited_lines: [...edited_lines] }),
      });
    },
    onSuccess: (result) => {
      studio.adoptServerDraft(
        { draft: result.draft, revision: result.revision },
        { label: "Accepted suggestion" },
      );
      return remember(result.suggestion);
    },
  });

  const reject = useMutation({
    mutationFn: ({
      suggestion,
      reason,
    }: {
      suggestion: Suggestion;
      reason: RejectRequest["reason"];
    }) => rejectSuggestion(songId, suggestion.id, reason === undefined ? {} : { reason }),
    onSuccess: (suggestion) => remember(suggestion),
  });

  return { run, accept, reject };
}

// Reruns the same tool on the same target, asking for directions unlike the shown ones.
export function moreOptionsRequest(suggestion: Suggestion): ToolRunRequest | null {
  if (suggestion.kind === "chat" || suggestion.status === "info") {
    return null;
  }
  return {
    tool: suggestion.kind,
    target: suggestion.target,
    options: suggestion.options ?? { language_mix: "match" },
    avoid_suggestion_id: suggestion.id,
  };
}
