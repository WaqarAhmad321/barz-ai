import { useInfiniteQuery } from "@tanstack/react-query";
import { Lightbulb } from "lucide-react";
import { PageTitle } from "@/shared/a11y/page-title";
import { toApiError } from "@/shared/api/api-error";
import { messageForError } from "@/shared/api/error-message";
import { Button } from "@/shared/ui/button";
import { EmptyState } from "@/shared/ui/empty-state";
import { ErrorState } from "@/shared/ui/error-state";
import { Skeleton } from "@/shared/ui/skeleton";
import { ideasQuery } from "../api/ideas-api";
import { IdeaComposer } from "../components/idea-composer";
import { IdeaRow } from "../components/idea-row";

const SKELETON_ROWS = 3;

export function IdeasPage() {
  const list = useInfiniteQuery(ideasQuery);
  const ideas = list.data?.pages.flatMap((page) => page.items) ?? [];

  return (
    <main className="mx-auto flex w-full max-w-3xl flex-col gap-6 px-4 py-8 md:px-8">
      <PageTitle parts={["Ideas"]} />
      <h1 className="type-display">Ideas</h1>
      <IdeaComposer />

      {list.isPending && (
        <ul aria-label="Loading ideas" className="flex flex-col gap-3">
          {Array.from({ length: SKELETON_ROWS }, (_, index) => (
            <li key={index}>
              <Skeleton className="h-24 w-full" />
            </li>
          ))}
        </ul>
      )}
      {list.isError && (
        <ErrorState
          title="Couldn't load your ideas"
          detail={messageForError(toApiError(list.error))}
          onRetry={() => void list.refetch()}
        />
      )}
      {list.isSuccess && ideas.length === 0 && (
        <EmptyState
          icon={Lightbulb}
          title="No ideas yet."
          description="Type one above, or send 'idea …' to the BARZ number on WhatsApp."
        />
      )}
      {ideas.length > 0 && (
        <ul aria-label="Your ideas" className="flex flex-col gap-3">
          {ideas.map((idea) => (
            <IdeaRow key={idea.id} idea={idea} />
          ))}
        </ul>
      )}
      {list.hasNextPage && (
        <Button
          variant="secondary"
          className="self-center"
          disabled={list.isFetchingNextPage}
          onClick={() => void list.fetchNextPage()}
        >
          {list.isFetchingNextPage ? "Loading…" : "Load more"}
        </Button>
      )}
    </main>
  );
}
