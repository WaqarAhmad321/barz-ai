import { keepPreviousData, useInfiniteQuery, useQuery } from "@tanstack/react-query";
import { Music, Plus, Search, X } from "lucide-react";
import { useEffect, useRef, useState } from "react";
import { Link, useLocation, useNavigate, useSearchParams } from "react-router";
import { SONG_SORTS, SONG_STATUSES, type ActivityItem, type SongStatus } from "@barz/shared";
import { IdeasCard } from "../components/ideas-card";
import { PageTitle } from "@/shared/a11y/page-title";
import { ApiError } from "@/shared/api/api-error";
import { messageForError } from "@/shared/api/error-message";
import { STATUS_LABELS } from "@/shared/lib/song-status";
import { cn } from "@/shared/lib/utils";
import { useSession } from "@/shared/session/session-query";
import { readsNewSongIntent } from "@/shared/shell/intents";
import { useShortcut } from "@/shared/shortcuts/shortcuts-context";
import { Button } from "@/shared/ui/button";
import { EmptyState } from "@/shared/ui/empty-state";
import { ErrorState } from "@/shared/ui/error-state";
import { Input } from "@/shared/ui/input";
import { LoadingBlock } from "@/shared/ui/loading-block";
import { libraryQuery, summaryQuery, type LibrarySort } from "../api/dashboard-api";
import { QuickCreateDialog } from "../components/quick-create";
import { createErrorText, useQuickCreate } from "../lib/quick-create";
import { SongCard } from "../components/song-card";
import { editedAgo } from "../lib/song-links";
import { homeSearch, joinPages, parseHomeFilters } from "../lib/home-filters";

const SEARCH_DEBOUNCE_MS = 250;
const SEARCH_MIN = 2;
const SEARCH_ID = "song-search";

const SORT_LABELS: Record<LibrarySort, string> = {
  recent: "Recent",
  created: "Newest",
  title: "Title",
  progress: "Progress",
};

function activityText(item: ActivityItem): string {
  switch (item.type) {
    case "created":
      return `Started ${item.song_title}`;
    case "status":
      return `${item.song_title} moved to ${STATUS_LABELS[item.to].label}`;
    case "version":
      return `Saved “${item.name ?? `v${String(item.number)}`}” in ${item.song_title}`;
    case "suggestion":
      return `You kept a ${item.kind} idea in ${item.song_title}`;
    case "take":
      return `New take on ${item.song_title} (${item.role})`;
    case "render":
      return `${item.kind === "master" ? "Mastered" : "Mixed"} ${item.song_title}`;
  }
}

function activityLink(item: ActivityItem): string {
  const base = `/songs/${item.song_id}`;
  switch (item.type) {
    case "version":
      return `${base}/history/versions/${item.version_id}`;
    case "suggestion":
      return `${base}/history`;
    case "take":
      return `${base}/record/takes/${item.take_id}`;
    case "render":
      return `${base}/mix`;
    case "created":
    case "status":
      return `${base}/write`;
  }
}

function FirstSong() {
  const [idea, setIdea] = useState("");
  const create = useQuickCreate();
  const error = createErrorText(create.error);
  return (
    <div className="mx-auto flex max-w-md flex-col items-center gap-4 py-12 text-center">
      <Music className="size-6 text-ink-soft" aria-hidden />
      <h2 className="type-heading">Your studio is ready.</h2>
      <form
        className="flex w-full flex-col gap-2 sm:flex-row"
        onSubmit={(event) => {
          event.preventDefault();
          create.mutate({ theme: idea, title: "" });
        }}
      >
        <label htmlFor="first-idea" className="sr-only">
          What's on your mind?
        </label>
        <Input
          id="first-idea"
          value={idea}
          placeholder="What's on your mind?"
          onChange={(event) => {
            setIdea(event.target.value);
          }}
        />
        <Button type="submit" disabled={create.isPending}>
          Start writing
        </Button>
      </form>
      {error !== null && <p className="type-label text-danger">{error}</p>}
      <p className="type-body text-ink-soft">
        Or{" "}
        <Link className="underline underline-offset-4" to="/beats">
          add a beat
        </Link>{" "}
        and{" "}
        <Link className="underline underline-offset-4" to="/profile">
          set up your artist profile
        </Link>
        .
      </p>
    </div>
  );
}

export function StudioHomePage() {
  const session = useSession();
  const [params, setParams] = useSearchParams();
  const { filters, valid } = parseHomeFilters(params);
  const [searchText, setSearchText] = useState(filters.q);
  const location = useLocation();
  const navigate = useNavigate();
  const [creatingHere, setCreatingHere] = useState(false);
  // The shell's New song buttons arrive here with an intent in the navigation state.
  const creating = creatingHere || readsNewSongIntent(location.state);
  const setCreating = (open: boolean) => {
    setCreatingHere(open);
    if (!open && readsNewSongIntent(location.state)) {
      void navigate(
        { pathname: location.pathname, search: location.search },
        { replace: true, state: null },
      );
    }
  };
  const searchRef = useRef<HTMLInputElement>(null);

  const summary = useQuery(summaryQuery);
  const library = useInfiniteQuery({ ...libraryQuery(filters), placeholderData: keepPreviousData });
  const songs = joinPages(library.data?.pages ?? []);

  const setFilters = (patch: Partial<typeof filters>) => {
    setParams(homeSearch({ ...filters, ...patch }), { replace: true });
  };

  useEffect(() => {
    if (!valid) {
      setParams(homeSearch(filters), { replace: true });
    }
  }, [filters, setParams, valid]);

  // Depends only on the text and the URL, so re-renders don't keep restarting the wait.
  useEffect(() => {
    const trimmed = searchText.trim();
    const next = trimmed.length >= SEARCH_MIN ? trimmed : "";
    const current = parseHomeFilters(params).filters;
    if (next === current.q) {
      return undefined;
    }
    const timer = window.setTimeout(() => {
      setParams(homeSearch({ ...current, q: next }), { replace: true });
    }, SEARCH_DEBOUNCE_MS);
    return () => {
      window.clearTimeout(timer);
    };
  }, [params, searchText, setParams]);

  useShortcut({
    keys: "n",
    scope: "Your studio",
    description: "New song",
    handler: () => {
      setCreating(true);
    },
  });
  useShortcut({
    keys: "/",
    scope: "Your studio",
    description: "Search songs",
    handler: () => searchRef.current?.focus(),
  });

  const toggleStatus = (status: SongStatus) => {
    const on = filters.status.includes(status);
    setFilters({
      status: on ? filters.status.filter((s) => s !== status) : [...filters.status, status],
    });
  };

  const isNewArtist = summary.data?.counts.total === 0;
  const name = session?.profile.artist_name ?? null;
  const ideasCard = summary.data?.ideas && <IdeasCard ideas={summary.data.ideas} />;

  return (
    <div className="mx-auto flex w-full max-w-6xl flex-col gap-8 px-4 py-8 md:px-8">
      <PageTitle parts={["Your studio"]} />
      <header className="flex flex-wrap items-center justify-between gap-4">
        <h1 className="type-display">{name === null ? "Welcome back" : `Welcome back, ${name}`}</h1>
        <Button
          className="hidden md:inline-flex"
          onClick={() => {
            setCreating(true);
          }}
        >
          <Plus aria-hidden /> New song
        </Button>
      </header>

      {summary.isError && (
        <div className="flex items-center gap-3 rounded-md border border-line px-4 py-3 type-body text-ink-soft">
          Couldn't load your studio summary.
          <Button variant="link" size="dense" onClick={() => void summary.refetch()}>
            Retry
          </Button>
        </div>
      )}

      {isNewArtist ? (
        <>
          <FirstSong />
          {ideasCard}
        </>
      ) : (
        <>
          {summary.isPending && <LoadingBlock label="Loading your studio" />}
          {summary.data !== undefined && summary.data.continue.length > 0 && (
            <section aria-labelledby="continue-heading" className="flex flex-col gap-3">
              <h2 id="continue-heading" className="type-heading">
                Pick up where you left off
              </h2>
              <div className="grid grid-cols-1 gap-4 md:grid-cols-3">
                {summary.data.continue.map((song) => (
                  <SongCard key={song.id} song={song} large />
                ))}
              </div>
            </section>
          )}

          <div className="grid grid-cols-1 gap-8 lg:grid-cols-[minmax(0,1fr)_320px]">
            <section aria-labelledby="library-heading" className="flex min-w-0 flex-col gap-4">
              <h2 id="library-heading" className="type-heading">
                Songs
              </h2>
              <div className="flex flex-wrap items-center gap-3">
                <div className="relative min-w-56 flex-1">
                  <Search
                    className="pointer-events-none absolute top-1/2 left-3 size-4 -translate-y-1/2 text-ink-soft"
                    aria-hidden
                  />
                  <label htmlFor={SEARCH_ID} className="sr-only">
                    Search songs
                  </label>
                  <Input
                    id={SEARCH_ID}
                    ref={searchRef}
                    value={searchText}
                    placeholder="Search titles, themes and lyrics"
                    className="pl-9"
                    onChange={(event) => {
                      setSearchText(event.target.value);
                    }}
                    onKeyDown={(event) => {
                      if (event.key === "Escape") {
                        setSearchText("");
                        setFilters({ q: "" });
                      }
                    }}
                  />
                </div>
                <label className="flex items-center gap-2 type-label text-ink-soft">
                  Sort
                  <select
                    value={filters.sort}
                    onChange={(event) => {
                      const sort = SONG_SORTS.find((s) => s === event.target.value) ?? "recent";
                      setFilters({ sort });
                    }}
                    className="min-h-11 rounded-sm border border-control bg-surface px-2 type-ui text-ink"
                  >
                    {SONG_SORTS.map((sort) => (
                      <option key={sort} value={sort}>
                        {SORT_LABELS[sort]}
                      </option>
                    ))}
                  </select>
                </label>
              </div>
              <div
                role="group"
                aria-label="Filter by status"
                className="flex gap-2 overflow-x-auto pb-1"
              >
                {SONG_STATUSES.map((status) => {
                  const on = filters.status.includes(status);
                  const count = summary.data?.counts[status];
                  return (
                    <button
                      key={status}
                      type="button"
                      aria-pressed={on}
                      onClick={() => {
                        toggleStatus(status);
                      }}
                      className={cn(
                        "min-h-9 shrink-0 rounded-full border px-3 type-label",
                        on
                          ? "border-ink bg-ink text-page"
                          : "border-control text-ink-soft hover:text-ink",
                      )}
                    >
                      {STATUS_LABELS[status].label}
                      {count === undefined ? "" : ` ${String(count)}`}
                    </button>
                  );
                })}
                <button
                  type="button"
                  aria-pressed={filters.archived}
                  onClick={() => {
                    setFilters({ archived: !filters.archived });
                  }}
                  className={cn(
                    "min-h-9 shrink-0 rounded-full border px-3 type-label",
                    filters.archived
                      ? "border-ink bg-ink text-page"
                      : "border-control text-ink-soft hover:text-ink",
                  )}
                >
                  Archived
                  {summary.data === undefined ? "" : ` ${String(summary.data.counts.archived)}`}
                </button>
              </div>

              {library.isPending && <LoadingBlock label="Loading your songs" />}
              {library.isError && (
                <ErrorState
                  title="Couldn't load your songs"
                  detail={
                    library.error instanceof ApiError
                      ? messageForError(library.error)
                      : "Something went wrong."
                  }
                  onRetry={() => void library.refetch()}
                />
              )}
              {library.isSuccess &&
                songs.length === 0 &&
                (filters.q !== "" ? (
                  <EmptyState
                    icon={Search}
                    title={`No songs match “${filters.q}”`}
                    action={
                      <Button
                        variant="secondary"
                        onClick={() => {
                          setSearchText("");
                          setFilters({ q: "" });
                        }}
                      >
                        <X aria-hidden /> Clear search
                      </Button>
                    }
                  />
                ) : (
                  <EmptyState
                    icon={Music}
                    title={
                      filters.archived
                        ? "Nothing archived."
                        : `No songs in ${filters.status.map((s) => STATUS_LABELS[s].label).join(" or ")} yet.`
                    }
                  />
                ))}
              <div
                className={cn(
                  "grid grid-cols-1 gap-4 sm:grid-cols-2 xl:grid-cols-3",
                  library.isPlaceholderData && "opacity-70",
                )}
              >
                {songs.map((song) => (
                  <SongCard key={song.id} song={song} />
                ))}
              </div>
              {library.hasNextPage && (
                <Button
                  variant="secondary"
                  className="self-center"
                  disabled={library.isFetchingNextPage}
                  onClick={() => void library.fetchNextPage()}
                >
                  {library.isFetchingNextPage ? "Loading…" : "Load more"}
                </Button>
              )}
            </section>

            <aside className="flex flex-col gap-8">
              {ideasCard}
              <section aria-labelledby="recent-heading" className="flex flex-col gap-3">
                <h2 id="recent-heading" className="type-heading">
                  Recent
                </h2>
                {summary.data?.activity.length === 0 && (
                  <p className="type-body text-ink-soft">
                    What you do in your songs shows up here.
                  </p>
                )}
                <ol className="flex flex-col gap-3">
                  {summary.data?.activity.map((item) => (
                    <li key={item.id} className="flex flex-col">
                      <Link to={activityLink(item)} className="type-body text-ink hover:underline">
                        {activityText(item)}
                      </Link>
                      <span className="type-label text-ink-soft">
                        {editedAgo(item.at).replace("Edited ", "")}
                      </span>
                    </li>
                  ))}
                </ol>
                {summary.data !== undefined && summary.data.counts.total > 0 && (
                  <p className="mt-4 type-data text-ink-soft">
                    {summary.data.stats.in_progress} in progress · {summary.data.stats.finished}{" "}
                    finished · {summary.data.stats.bars_written} bars written ·{" "}
                    {summary.data.stats.takes_recorded} takes · {summary.data.stats.ideas_kept} AI
                    ideas kept
                  </p>
                )}
              </section>
            </aside>
          </div>
        </>
      )}
      <QuickCreateDialog open={creating} onOpenChange={setCreating} />
    </div>
  );
}
