import { useInfiniteQuery, useMutation, useQueryClient } from "@tanstack/react-query";
import { Music, Upload, X } from "lucide-react";
import { useRef, useState, type DragEvent } from "react";
import { Link, useSearchParams } from "react-router";
import { BEAT_SORTS, GENRES, PITCH_NAMES, SONG_MOODS, type Beat } from "@barz/shared";
import { PageTitle } from "@/shared/a11y/page-title";
import { toApiError } from "@/shared/api/api-error";
import { messageForError } from "@/shared/api/error-message";
import { cn } from "@/shared/lib/utils";
import { Button } from "@/shared/ui/button";
import { EmptyState } from "@/shared/ui/empty-state";
import { ErrorState } from "@/shared/ui/error-state";
import { nativeSelectClass } from "@/shared/ui/field-styles";
import { Input } from "@/shared/ui/input";
import { notifyError } from "@/shared/ui/notify";
import { Skeleton } from "@/shared/ui/skeleton";
import { fileUrl } from "@/shared/api/files";
import { deleteBeat, retryProcessing } from "../api/beats-api";
import { beatKeys, beatListQuery } from "../api/beats-keys";
import { useBeatUploads } from "../api/use-beat-uploads";
import { BeatCard } from "../components/beat-card";
import { moodLabel } from "../lib/labels";
import { filtersFrom, hasFilters, toggledList, withFilter, type FilterKey } from "../lib/filters";

const ACCEPTED = ".wav,.aif,.aiff,.flac,.mp3,.m4a,.aac,.ogg,.opus,.webm";
const SORT_LABELS: Record<(typeof BEAT_SORTS)[number], string> = {
  created_at: "Newest",
  title: "Title",
  bpm: "BPM",
  duration_ms: "Length",
  last_used_at: "Last used",
};

function Filters() {
  const [search, setSearch] = useSearchParams();
  const params = filtersFrom(search);
  const set = (key: FilterKey, value: string | null) => {
    setSearch(withFilter(search, key, value), { replace: true });
  };
  return (
    <section
      aria-label="Filters"
      className="grid gap-3 rounded-md border border-line bg-surface p-3"
    >
      <div className="grid gap-2 sm:grid-cols-[2fr_1fr_1fr_1fr]">
        <label className="grid gap-1">
          <span className="type-label text-ink-soft">Search</span>
          <Input
            defaultValue={params.q ?? ""}
            placeholder="Title, producer or tag"
            onChange={(event) => {
              set("q", event.target.value);
            }}
          />
        </label>
        <label className="grid gap-1">
          <span className="type-label text-ink-soft">BPM from</span>
          <Input
            type="number"
            min={40}
            max={240}
            defaultValue={params.bpm_min ?? ""}
            onChange={(event) => {
              set("bpm_min", event.target.value);
            }}
          />
        </label>
        <label className="grid gap-1">
          <span className="type-label text-ink-soft">BPM to</span>
          <Input
            type="number"
            min={40}
            max={240}
            defaultValue={params.bpm_max ?? ""}
            onChange={(event) => {
              set("bpm_max", event.target.value);
            }}
          />
        </label>
        <label className="grid gap-1">
          <span className="type-label text-ink-soft">Sort</span>
          <select
            className={nativeSelectClass}
            value={`${params.sort ?? "created_at"}:${params.order ?? "desc"}`}
            onChange={(event) => {
              const [sort = "created_at", order = "desc"] = event.target.value.split(":");
              setSearch(withFilter(withFilter(search, "sort", sort), "order", order), {
                replace: true,
              });
            }}
          >
            {BEAT_SORTS.flatMap((sort) =>
              (["desc", "asc"] as const).map((order) => (
                <option key={`${sort}:${order}`} value={`${sort}:${order}`}>
                  {SORT_LABELS[sort]} {order === "asc" ? "↑" : "↓"}
                </option>
              )),
            )}
          </select>
        </label>
      </div>
      <div className="flex flex-wrap items-center gap-3">
        <label className="flex items-center gap-2 type-body text-ink">
          <input
            type="checkbox"
            className="size-4 accent-ink"
            checked={params.include_half_double === "true"}
            onChange={(event) => {
              set("include_half_double", event.target.checked ? "true" : null);
            }}
          />
          Include half and double time
        </label>
        <label className="flex items-center gap-2 type-body text-ink">
          <span>Key</span>
          <select
            className={cn(nativeSelectClass, "w-auto")}
            value={params.key === undefined ? "" : `${params.key}:${params.mode ?? ""}`}
            onChange={(event) => {
              const [key = "", mode = ""] = event.target.value.split(":");
              setSearch(withFilter(withFilter(search, "key", key), "mode", mode), {
                replace: true,
              });
            }}
          >
            <option value="">Any</option>
            {PITCH_NAMES.flatMap((name, pitch) =>
              (["major", "minor"] as const).map((mode) => (
                <option key={`${name}-${mode}`} value={`${String(pitch)}:${mode}`}>
                  {name} {mode}
                </option>
              )),
            )}
          </select>
        </label>
        <label className="flex items-center gap-2 type-body text-ink">
          <input
            type="checkbox"
            className="size-4 accent-ink"
            checked={params.archived === "true"}
            onChange={(event) => {
              set("archived", event.target.checked ? "true" : null);
            }}
          />
          Archived
        </label>
      </div>
      <div role="group" aria-label="Moods" className="flex flex-wrap gap-1">
        {SONG_MOODS.map((mood) => {
          const on = (params.moods ?? "").split(",").includes(mood);
          return (
            <Button
              key={mood}
              size="dense"
              variant={on ? "secondary" : "ghost"}
              aria-pressed={on}
              onClick={() => {
                set("moods", toggledList(params.moods, mood));
              }}
            >
              {moodLabel(mood)}
            </Button>
          );
        })}
      </div>
      <div role="group" aria-label="Genres" className="flex flex-wrap gap-1">
        {GENRES.map((genre) => {
          const on = (params.genres ?? "").split(",").includes(genre.id);
          return (
            <Button
              key={genre.id}
              size="dense"
              variant={on ? "secondary" : "ghost"}
              aria-pressed={on}
              onClick={() => {
                set("genres", toggledList(params.genres, genre.id));
              }}
            >
              {genre.label}
            </Button>
          );
        })}
      </div>
    </section>
  );
}

function Uploads({ uploads }: { uploads: ReturnType<typeof useBeatUploads> }) {
  if (uploads.items.length === 0) {
    return null;
  }
  return (
    <section
      aria-label="Uploads"
      className="grid gap-2 rounded-md border border-line bg-surface p-3"
    >
      {uploads.items.map((item) => (
        <div key={item.key} className="flex items-center gap-3 type-body">
          <span className="min-w-0 flex-1 truncate text-ink">{item.name}</span>
          {item.status === "uploading" && (
            <progress
              className="w-32"
              max={1}
              value={item.progress}
              aria-label={`Uploading ${item.name}`}
            />
          )}
          {item.status === "queued" && <span className="type-label text-ink-soft">Waiting</span>}
          {item.status === "done" && <span className="type-label text-success">Uploaded</span>}
          {item.status === "cancelled" && (
            <span className="type-label text-ink-soft">Cancelled</span>
          )}
          {item.status === "failed" && (
            <span role="alert" className="type-label text-danger">
              {item.error}
              {item.existing_beat_id !== null && (
                <Link to={`/beats/${item.existing_beat_id}`} className="ml-2 underline">
                  Open
                </Link>
              )}
            </span>
          )}
          {(item.status === "queued" || item.status === "uploading") && (
            <Button
              variant="ghost"
              size="icon-dense"
              aria-label={`Cancel ${item.name}`}
              onClick={() => {
                uploads.cancel(item.key);
              }}
            >
              <X aria-hidden />
            </Button>
          )}
        </div>
      ))}
      <Button
        variant="ghost"
        size="dense"
        className="justify-self-start"
        onClick={() => {
          uploads.clearFinished();
        }}
      >
        Clear finished
      </Button>
    </section>
  );
}

export function BeatLibraryPage() {
  const [search, setSearch] = useSearchParams();
  const params = filtersFrom(search);
  const queryClient = useQueryClient();
  const list = useInfiniteQuery(beatListQuery(params));
  const uploads = useBeatUploads();
  const fileInput = useRef<HTMLInputElement>(null);
  const audio = useRef<HTMLAudioElement>(null);
  const [playingId, setPlayingId] = useState<string | null>(null);
  const [dragging, setDragging] = useState(false);
  const beats = list.data?.pages.flatMap((page) => page.items) ?? [];

  const changed = () => queryClient.invalidateQueries({ queryKey: beatKeys.all() });
  const retry = useMutation({
    mutationFn: (beat: Beat) => retryProcessing(beat.id),
    onSuccess: changed,
    onError: (error) => {
      notifyError(toApiError(error));
    },
  });
  const remove = useMutation({
    mutationFn: (beat: Beat) => deleteBeat(beat.id),
    onSuccess: changed,
    onError: (error) => {
      notifyError(toApiError(error));
    },
  });

  // One player for the page: starting another beat stops the first.
  function togglePlay(beat: Beat) {
    const element = audio.current;
    if (element === null || beat.files.stream_id === null) {
      return;
    }
    if (playingId === beat.id) {
      element.pause();
      setPlayingId(null);
      return;
    }
    element.src = fileUrl(beat.files.stream_id);
    void element.play().then(
      () => {
        setPlayingId(beat.id);
      },
      () => {
        setPlayingId(null);
      },
    );
  }

  function onDrop(event: DragEvent<HTMLElement>) {
    event.preventDefault();
    setDragging(false);
    uploads.add(event.dataTransfer.files);
  }

  return (
    <div
      className={cn(
        "mx-auto flex w-full max-w-6xl flex-col gap-6 px-4 py-8 md:px-8",
        dragging && "outline-2 outline-ink outline-dashed",
      )}
      onDragOver={(event) => {
        event.preventDefault();
        setDragging(true);
      }}
      onDragLeave={() => {
        setDragging(false);
      }}
      onDrop={onDrop}
    >
      <PageTitle parts={["Beats"]} />
      <div className="flex flex-wrap items-center justify-between gap-3">
        <h1 className="type-display">Beats</h1>
        <Button
          onClick={() => {
            fileInput.current?.click();
          }}
        >
          <Upload aria-hidden />
          Upload beats
        </Button>
        <input
          ref={fileInput}
          type="file"
          accept={ACCEPTED}
          multiple
          className="sr-only"
          aria-label="Choose beat files"
          onChange={(event) => {
            if (event.target.files !== null) {
              uploads.add(event.target.files);
            }
            event.target.value = "";
          }}
        />
      </div>
      <Uploads uploads={uploads} />
      <Filters />
      <audio
        ref={audio}
        onEnded={() => {
          setPlayingId(null);
        }}
      >
        <track kind="captions" />
      </audio>
      {list.isPending ? (
        <div className="grid gap-3 sm:grid-cols-2 lg:grid-cols-3">
          {Array.from({ length: 6 }, (_, index) => (
            <Skeleton key={`skeleton-${String(index)}`} className="h-32" />
          ))}
        </div>
      ) : list.isError ? (
        <ErrorState
          title="Couldn't load your beats"
          detail={messageForError(toApiError(list.error))}
          onRetry={() => {
            void list.refetch();
          }}
        />
      ) : beats.length === 0 ? (
        hasFilters(params) ? (
          <EmptyState
            icon={Music}
            title="No beats match"
            action={
              <Button
                variant="secondary"
                onClick={() => {
                  setSearch(new URLSearchParams(), { replace: true });
                }}
              >
                Clear filters
              </Button>
            }
          />
        ) : (
          <EmptyState
            icon={Upload}
            title="Upload your first beat"
            description="WAV, AIFF, FLAC, MP3, M4A, OGG or Opus, up to 120 MB and 10 seconds to 10 minutes. Drop files anywhere on this page."
          />
        )
      ) : (
        <>
          <div className="grid gap-3 sm:grid-cols-2 lg:grid-cols-3">
            {beats.map((beat) => (
              <BeatCard
                key={beat.id}
                beat={beat}
                playing={playingId === beat.id}
                onTogglePlay={togglePlay}
                onRetry={(target) => {
                  retry.mutate(target);
                }}
                onDelete={(target) => {
                  remove.mutate(target);
                }}
              />
            ))}
          </div>
          {list.hasNextPage && (
            <Button
              variant="secondary"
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
