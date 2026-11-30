import { useInfiniteQuery } from "@tanstack/react-query";
import { Lightbulb } from "lucide-react";
import { useState } from "react";
import type { SuggestionStatus } from "@barz/shared";
import { toApiError } from "@/shared/api/api-error";
import { messageForError } from "@/shared/api/error-message";
import { cn } from "@/shared/lib/utils";
import { useStudio } from "@/shared/studio/studio-context";
import { Button } from "@/shared/ui/button";
import { EmptyState } from "@/shared/ui/empty-state";
import { ErrorState } from "@/shared/ui/error-state";
import { LoadingBlock } from "@/shared/ui/loading-block";
import { suggestionListQuery } from "../api/cowriter-keys";
import { SuggestionCardView } from "./suggestion-card";

const FILTERS: readonly { label: string; status: SuggestionStatus | undefined }[] = [
  { label: "All", status: undefined },
  { label: "Waiting", status: "pending" },
  { label: "Accepted", status: "accepted" },
  { label: "Rejected", status: "rejected" },
  { label: "Notes", status: "info" },
];

export function SuggestionHistory({ onOpen }: { onOpen: (id: string) => void }) {
  const studio = useStudio();
  const [status, setStatus] = useState<SuggestionStatus | undefined>(undefined);
  const list = useInfiniteQuery(
    suggestionListQuery(studio.song_id, status === undefined ? {} : { status }),
  );
  const items = list.data?.pages.flatMap((page) => page.items) ?? [];
  return (
    <div className="flex min-h-0 flex-1 flex-col gap-3 overflow-y-auto p-4">
      <div role="group" aria-label="Filter suggestions" className="flex flex-wrap gap-1">
        {FILTERS.map((filter) => (
          <button
            key={filter.label}
            type="button"
            aria-pressed={filter.status === status}
            onClick={() => {
              setStatus(filter.status);
            }}
            className={cn(
              "min-h-9 rounded-sm px-3 type-ui",
              filter.status === status ? "bg-raised text-ink" : "text-ink-soft hover:text-ink",
            )}
          >
            {filter.label}
          </button>
        ))}
      </div>
      {list.isPending ? (
        <LoadingBlock label="Loading suggestions" />
      ) : list.isError ? (
        <ErrorState
          title="Couldn't load suggestions"
          detail={messageForError(toApiError(list.error))}
          onRetry={() => {
            void list.refetch();
          }}
        />
      ) : items.length === 0 ? (
        <EmptyState
          icon={Lightbulb}
          title="No suggestions yet"
          description="Run a tool or ask the co-writer for lines; every proposal lands here."
        />
      ) : (
        <>
          {items.map((suggestion) => (
            <SuggestionCardView key={suggestion.id} suggestion={suggestion} onOpen={onOpen} />
          ))}
          {list.hasNextPage && (
            <Button
              variant="ghost"
              size="dense"
              className="self-center"
              disabled={list.isFetchingNextPage}
              onClick={() => {
                void list.fetchNextPage();
              }}
            >
              {list.isFetchingNextPage ? "Loading…" : "Load more"}
            </Button>
          )}
        </>
      )}
    </div>
  );
}
