import { useMutation, useQueryClient } from "@tanstack/react-query";
import { useState } from "react";
import { IDEA_TEXT_MAX } from "@barz/shared";
import { toApiError } from "@/shared/api/api-error";
import { messageForError } from "@/shared/api/error-message";
import { queryKeyRoots } from "@/shared/api/query-keys";
import { Button } from "@/shared/ui/button";
import { Textarea } from "@/shared/ui/textarea";
import { createIdea, ideaKeys } from "../api/ideas-api";

export function IdeaComposer() {
  const queryClient = useQueryClient();
  const [text, setText] = useState("");
  const save = useMutation({
    mutationFn: createIdea,
    onSuccess: async () => {
      setText("");
      await Promise.all([
        queryClient.invalidateQueries({ queryKey: ideaKeys.all() }),
        queryClient.invalidateQueries({ queryKey: queryKeyRoots.dashboard }),
      ]);
    },
  });
  const trimmed = text.trim();
  const error = save.error === null ? null : messageForError(toApiError(save.error));

  const submit = () => {
    if (trimmed !== "" && !save.isPending) {
      save.mutate({ text: trimmed, links: [] });
    }
  };

  return (
    <form
      className="flex flex-col gap-2"
      onSubmit={(event) => {
        event.preventDefault();
        submit();
      }}
    >
      <label htmlFor="idea-text" className="sr-only">
        New idea
      </label>
      <Textarea
        id="idea-text"
        value={text}
        maxLength={IDEA_TEXT_MAX}
        placeholder="A line, a hook, a link. Jot it down."
        onChange={(event) => {
          setText(event.target.value);
        }}
        onKeyDown={(event) => {
          if (event.key === "Enter" && (event.ctrlKey || event.metaKey)) {
            event.preventDefault();
            submit();
          }
        }}
      />
      <div className="flex items-center justify-between gap-3">
        <span className="type-label text-ink-soft">Ctrl+Enter saves</span>
        <Button type="submit" disabled={trimmed === "" || save.isPending}>
          {save.isPending ? "Saving…" : "Save idea"}
        </Button>
      </div>
      {error !== null && (
        <p role="alert" className="type-label text-danger">
          {error}
        </p>
      )}
    </form>
  );
}
