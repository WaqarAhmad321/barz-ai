import { useInfiniteQuery } from "@tanstack/react-query";
import { History } from "lucide-react";
import { useState } from "react";
import { Link } from "react-router";
import type { HistoryEvent, HistoryType } from "@barz/shared";
import { PageTitle } from "@/shared/a11y/page-title";
import { ApiError } from "@/shared/api/api-error";
import { messageForError } from "@/shared/api/error-message";
import { cn } from "@/shared/lib/utils";
import { useStudio } from "@/shared/studio/studio-context";
import { Button } from "@/shared/ui/button";
import { EmptyState } from "@/shared/ui/empty-state";
import { ErrorState } from "@/shared/ui/error-state";
import { LoadingBlock } from "@/shared/ui/loading-block";
import { historyQuery } from "../api/songs-keys";
import { useVersionMutations } from "../api/use-song-mutations";
import { RestoreDialog, type RestoreTarget } from "../components/restore-dialog";
import { REASON_LABELS } from "../components/version-labels";
import { STATUS_LABELS } from "@/shared/lib/song-status";

const FILTERS: { label: string; types: readonly HistoryType[] }[] = [
  { label: "All", types: [] },
  { label: "Versions", types: ["version"] },
  { label: "AI", types: ["suggestion"] },
  { label: "Takes", types: ["take"] },
  { label: "Mixes", types: ["render"] },
  { label: "Status", types: ["status", "created"] },
];

function dayOf(iso: string): string {
  return new Date(iso).toLocaleDateString([], { weekday: "long", month: "long", day: "numeric" });
}

function VersionItem({
  event,
  songId,
  onRestore,
}: {
  event: Extract<HistoryEvent, { type: "version" }>;
  songId: string;
  onRestore: (target: RestoreTarget) => void;
}) {
  const { rename, remove } = useVersionMutations(songId);
  const [naming, setNaming] = useState(false);
  const [name, setName] = useState(event.name ?? "");
  const base = `/songs/${songId}/history`;
  const title = event.name ?? `v${String(event.number)}`;

  return (
    <div className="flex flex-col gap-2">
      <p className="type-ui text-ink">
        <span className="type-data text-ink-soft">v{event.number}</span> {title}
        <span className="type-label text-ink-soft"> · {REASON_LABELS[event.reason]}</span>
      </p>
      {naming ? (
        <form
          className="flex gap-2"
          onSubmit={(submitted) => {
            submitted.preventDefault();
            const trimmed = name.trim();
            rename.mutate(
              { versionId: event.version_id, name: trimmed === "" ? null : trimmed },
              {
                onSuccess: () => {
                  setNaming(false);
                },
              },
            );
          }}
        >
          <label className="sr-only" htmlFor={`name-${event.version_id}`}>
            Version name
          </label>
          <input
            id={`name-${event.version_id}`}
            value={name}
            maxLength={80}
            onChange={(changed) => {
              setName(changed.target.value);
            }}
            className="min-h-9 flex-1 rounded-sm border border-control bg-surface px-2 type-ui"
          />
          <Button type="submit" size="dense" disabled={rename.isPending}>
            Save
          </Button>
        </form>
      ) : (
        <div className="flex flex-wrap gap-1">
          <Button asChild variant="secondary" size="dense">
            <Link to={`${base}/versions/${event.version_id}`}>View</Link>
          </Button>
          <Button asChild variant="ghost" size="dense">
            <Link to={`${base}/compare?from=${event.version_id}&to=current`}>
              Compare with current
            </Link>
          </Button>
          <Button
            variant="ghost"
            size="dense"
            onClick={() => {
              onRestore({ id: event.version_id, number: event.number });
            }}
          >
            Restore
          </Button>
          <Button
            variant="ghost"
            size="dense"
            onClick={() => {
              setNaming(true);
            }}
          >
            {event.name === null ? "Name" : "Rename"}
          </Button>
          {event.reason !== "take" && (
            <Button
              variant="ghost"
              size="dense"
              className="text-danger"
              disabled={remove.isPending}
              onClick={() => {
                remove.mutate(event.version_id);
              }}
            >
              Delete
            </Button>
          )}
        </div>
      )}
    </div>
  );
}

function EventBody({
  event,
  songId,
  onRestore,
}: {
  event: HistoryEvent;
  songId: string;
  onRestore: (target: RestoreTarget) => void;
}) {
  switch (event.type) {
    case "created":
      return <p className="type-ui text-ink">Song created</p>;
    case "status":
      return (
        <p className="type-ui text-ink">
          Status set to {STATUS_LABELS[event.to].label}
          {event.source === "auto" && (
            <span className="type-label text-ink-soft"> · automatic</span>
          )}
        </p>
      );
    case "version":
      return <VersionItem event={event} songId={songId} onRestore={onRestore} />;
    case "suggestion":
      return (
        <div className="flex flex-col gap-1">
          <p className="type-ui text-ink">
            Co-writer suggestion {event.status}{" "}
            <span className="type-label text-ink-soft">· {event.kind}</span>
          </p>
          <p className="type-body text-ink-soft line-through">{event.original_lines.join(" / ")}</p>
          {event.final_lines !== null && (
            <p className="type-body text-ink">{event.final_lines.join(" / ")}</p>
          )}
        </div>
      );
    case "take":
      return (
        <p className="type-ui text-ink">
          Take recorded: {event.name}{" "}
          <Link
            className="underline underline-offset-4"
            to={`/songs/${songId}/record/takes/${event.take_id}`}
          >
            Open
          </Link>
        </p>
      );
    case "render":
      return (
        <p className="type-ui text-ink">
          {event.kind === "master" ? "Master" : "Mix"} rendered
          {event.achieved_lufs !== null && (
            <span className="type-data text-ink-soft">
              {" "}
              · {event.achieved_lufs.toFixed(1)} LUFS
            </span>
          )}{" "}
          <Link className="underline underline-offset-4" to={`/songs/${songId}/mix`}>
            Open
          </Link>
        </p>
      );
  }
}

export function HistoryTabPage() {
  const studio = useStudio();
  const [filter, setFilter] = useState(0);
  const [restoring, setRestoring] = useState<RestoreTarget | null>(null);
  const types = FILTERS[filter]?.types ?? [];
  const history = useInfiniteQuery(historyQuery(studio.song_id, types));
  const events = history.data?.pages.flatMap((page) => page.items) ?? [];

  const days = new Map<string, HistoryEvent[]>();
  for (const event of events) {
    const day = dayOf(event.at);
    days.set(day, [...(days.get(day) ?? []), event]);
  }

  return (
    <div className="mx-auto flex w-full max-w-lyrics flex-col gap-6 px-4 py-8 md:px-8">
      <PageTitle parts={["History", studio.song.title]} />
      <div className="flex flex-wrap items-center justify-between gap-3">
        <h1 className="type-display">History</h1>
        <Button asChild variant="secondary" size="dense">
          <Link to={`/songs/${studio.song_id}/history/compare`}>Compare versions</Link>
        </Button>
      </div>
      <div role="group" aria-label="Show" className="flex flex-wrap gap-2">
        {FILTERS.map((option, index) => (
          <button
            key={option.label}
            type="button"
            aria-pressed={filter === index}
            onClick={() => {
              setFilter(index);
            }}
            className={cn(
              "min-h-9 rounded-full border px-3 type-label",
              filter === index
                ? "border-ink bg-ink text-page"
                : "border-control text-ink-soft hover:text-ink",
            )}
          >
            {option.label}
          </button>
        ))}
      </div>

      {history.isPending && <LoadingBlock label="Loading the history" />}
      {history.isError && (
        <ErrorState
          title="Couldn't load the history"
          detail={
            history.error instanceof ApiError
              ? messageForError(history.error)
              : "Something went wrong."
          }
          onRetry={() => void history.refetch()}
        />
      )}
      {history.isSuccess && events.length === 0 && (
        <EmptyState
          icon={History}
          title="Your song's story starts here"
          description="Save a version or try the co-writer."
        />
      )}
      {[...days.entries()].map(([day, items]) => (
        <section key={day} aria-label={day} className="flex flex-col gap-3">
          <h2 className="type-label uppercase tracking-wide text-ink-soft">{day}</h2>
          <ol className="flex flex-col gap-4">
            {items.map((event) => (
              <li key={event.id} className="flex gap-4 border-l border-line pl-4">
                <time dateTime={event.at} className="w-16 shrink-0 type-data text-ink-soft">
                  {new Date(event.at).toLocaleTimeString([], {
                    hour: "numeric",
                    minute: "2-digit",
                  })}
                </time>
                <div className="min-w-0 flex-1">
                  <EventBody event={event} songId={studio.song_id} onRestore={setRestoring} />
                </div>
              </li>
            ))}
          </ol>
        </section>
      ))}
      {history.hasNextPage && (
        <Button
          variant="secondary"
          className="self-center"
          disabled={history.isFetchingNextPage}
          onClick={() => void history.fetchNextPage()}
        >
          {history.isFetchingNextPage ? "Loading…" : "Load more"}
        </Button>
      )}
      <RestoreDialog
        target={restoring}
        onClose={() => {
          setRestoring(null);
        }}
      />
    </div>
  );
}
