import { useInfiniteQuery } from "@tanstack/react-query";
import { NotebookPen } from "lucide-react";
import type { BarSlotProps } from "@/shared/studio/slots";
import { useStudio } from "@/shared/studio/studio-context";
import { Button } from "@/shared/ui/button";
import { suggestionListQuery } from "../api/cowriter-keys";
import { notesForBar } from "../lib/bar-notes";

const NOTES_FILTER = { status: "info" } as const;

// The co-writer's latest feedback, pinned in the margin beside the bar it is about.
export function BarFeedbackNote({ bar_id }: BarSlotProps) {
  const studio = useStudio();
  const list = useInfiniteQuery(suggestionListQuery(studio.song_id, NOTES_FILTER));
  const notes = notesForBar(list.data?.pages[0]?.items[0], bar_id);
  if (notes.length === 0) {
    return null;
  }
  return (
    <ul aria-label="Co-writer notes" className="mt-1 flex flex-col gap-1">
      {notes.map((note) => (
        <li
          key={note.key}
          className="flex items-start gap-2 border-l-2 border-ink-faint py-0.5 pl-2 type-label text-ink-soft"
        >
          <NotebookPen className="mt-0.5 size-3.5 shrink-0" aria-hidden />
          <span className="min-w-0 flex-1">
            {note.bars > 1 && (
              <span className="type-data text-ink-faint">{String(note.bars)} bars · </span>
            )}
            {note.text}
          </span>
          {note.child_suggestion_id !== null && (
            <Button
              variant="link"
              size="dense"
              className="h-auto shrink-0 p-0"
              onClick={() => {
                if (note.child_suggestion_id !== null) {
                  studio.openPanel("cowriter", { suggestion_id: note.child_suggestion_id });
                }
              }}
            >
              See new wording
            </Button>
          )}
        </li>
      ))}
    </ul>
  );
}
