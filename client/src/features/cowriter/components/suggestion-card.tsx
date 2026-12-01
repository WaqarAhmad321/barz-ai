import { useQuery } from "@tanstack/react-query";
import type { Suggestion } from "@barz/shared";
import { useStudio } from "@/shared/studio/studio-context";
import { Badge } from "@/shared/ui/badge";
import { Button } from "@/shared/ui/button";
import { Skeleton } from "@/shared/ui/skeleton";
import { suggestionQuery } from "../api/cowriter-keys";
import { kindLabel, statusLabel } from "./suggestion-labels";

function preview(suggestion: Suggestion): string {
  if (suggestion.report !== null) {
    return suggestion.report.summary;
  }
  const first = suggestion.directions[0];
  return first?.lines?.[0] ?? first?.title ?? first?.concept?.logline ?? first?.label ?? "";
}

export function SuggestionCardView({
  suggestion,
  onOpen,
}: {
  suggestion: Suggestion;
  onOpen: (id: string) => void;
}) {
  const flagged = suggestion.directions.some((direction) =>
    direction.flags.includes("not_a_rhyme"),
  );
  return (
    <article
      aria-label={`${kindLabel(suggestion.kind)} suggestion`}
      className="grid gap-2 rounded-md border border-line bg-surface p-3"
    >
      <div className="flex flex-wrap items-center gap-1.5">
        <span className="type-ui text-ink">{kindLabel(suggestion.kind)}</span>
        <Badge variant={suggestion.status === "pending" ? "neutral" : "outline"}>
          {statusLabel(suggestion.status)}
        </Badge>
        {suggestion.directions.length > 1 && (
          <Badge variant="outline">{String(suggestion.directions.length)} directions</Badge>
        )}
        {flagged && <Badge variant="warning">Rhyme check flagged</Badge>}
        {suggestion.is_stale && <Badge variant="warning">Bars changed since</Badge>}
      </div>
      <p className="line-clamp-2 type-body text-ink-soft">{preview(suggestion)}</p>
      <Button
        variant="secondary"
        size="dense"
        className="justify-self-start"
        onClick={() => {
          onOpen(suggestion.id);
        }}
      >
        {suggestion.status === "pending" ? "Compare and decide" : "Open"}
      </Button>
    </article>
  );
}

// A card for a suggestion known by id (a chat message's proposals).
export function SuggestionCard({
  suggestionId,
  onOpen,
}: {
  suggestionId: string;
  onOpen: (id: string) => void;
}) {
  const studio = useStudio();
  const query = useQuery(suggestionQuery(studio.song_id, suggestionId));
  if (query.data === undefined) {
    return query.isError ? null : <Skeleton className="h-24 w-full" />;
  }
  return <SuggestionCardView suggestion={query.data} onOpen={onOpen} />;
}
