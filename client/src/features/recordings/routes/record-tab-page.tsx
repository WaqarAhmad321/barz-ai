import { useInfiniteQuery, useMutation, useQueryClient } from "@tanstack/react-query";
import { Circle, Mic, Star, Upload } from "lucide-react";
import { useRef, useState } from "react";
import { Link } from "react-router";
import { TAKE_ROLES, type TakeRole } from "@barz/shared";
import { PageTitle } from "@/shared/a11y/page-title";
import { toApiError } from "@/shared/api/api-error";
import { messageForError } from "@/shared/api/error-message";
import { formatDuration } from "@/shared/audio/musical-time";
import { useStudio } from "@/shared/studio/studio-context";
import { Badge } from "@/shared/ui/badge";
import { Button } from "@/shared/ui/button";
import { EmptyState } from "@/shared/ui/empty-state";
import { ErrorState } from "@/shared/ui/error-state";
import { fieldClass } from "@/shared/ui/field-styles";
import { Skeleton } from "@/shared/ui/skeleton";
import { notifyError } from "@/shared/ui/notify";
import {
  createTake,
  deleteTake,
  patchTake,
  recordingKeys,
  retryTakeProcessing,
  takesQuery,
} from "../api/recordings-api";

const ACCEPTED = ".wav,.aif,.aiff,.flac,.mp3,.m4a,.mp4,.aac,.ogg,.opus,.webm";
const ROLE_LABELS: Record<TakeRole, string> = { main: "Main", double: "Doubles", adlib: "Ad-libs" };
const FAILURE_TEXT: Record<string, string> = {
  audio_unreadable: "The file couldn't be read as audio.",
  no_audio_stream: "The file has no audio in it.",
  duration_out_of_range: "Takes must be 3 seconds to 10 minutes long.",
  ingest_failed: "Processing didn't finish. Try again.",
};

function UploadTake({ songId, beatId }: { songId: string; beatId: string | null }) {
  const queryClient = useQueryClient();
  const input = useRef<HTMLInputElement>(null);
  const [hint, setHint] = useState<"starts_with_beat" | "contains_beat" | "no_beat">(
    "starts_with_beat",
  );
  const [progress, setProgress] = useState(0);
  const upload = useMutation({
    mutationFn: (file: File) =>
      createTake(
        songId,
        file,
        file.name,
        {
          source: "uploaded",
          beat_id: hint === "no_beat" ? null : beatId,
          role: "main",
          lyric_scope: null,
          timing_hint: beatId === null ? "no_beat" : hint,
        },
        crypto.randomUUID(),
        setProgress,
      ),
    onSuccess: () => queryClient.invalidateQueries({ queryKey: recordingKeys.list(songId) }),
  });
  return (
    <div className="flex flex-wrap items-center gap-2">
      {beatId !== null && (
        <label className="flex items-center gap-2 type-label text-ink-soft">
          <span>The file</span>
          <select
            className={`${fieldClass} w-auto`}
            value={hint}
            onChange={(event) => {
              const value = event.target.value;
              setHint(
                value === "contains_beat"
                  ? "contains_beat"
                  : value === "no_beat"
                    ? "no_beat"
                    : "starts_with_beat",
              );
            }}
          >
            <option value="starts_with_beat">starts with the beat</option>
            <option value="contains_beat">has the beat in it</option>
            <option value="no_beat">has no beat</option>
          </select>
        </label>
      )}
      <Button
        variant="secondary"
        disabled={upload.isPending}
        onClick={() => {
          input.current?.click();
        }}
      >
        <Upload aria-hidden />
        {upload.isPending ? `Uploading ${String(Math.round(progress * 100))}%` : "Upload a take"}
      </Button>
      <input
        ref={input}
        type="file"
        accept={ACCEPTED}
        className="sr-only"
        aria-label="Choose a take file"
        onChange={(event) => {
          const file = event.target.files?.[0];
          if (file !== undefined) {
            upload.mutate(file);
          }
          event.target.value = "";
        }}
      />
      {upload.error !== null && (
        <span role="alert" className="type-label text-danger">
          {messageForError(toApiError(upload.error))}
        </span>
      )}
    </div>
  );
}

export function RecordTabPage() {
  const studio = useStudio();
  const songId = studio.song_id;
  const queryClient = useQueryClient();
  const list = useInfiniteQuery(takesQuery(songId));
  const [selected, setSelected] = useState<readonly string[]>([]);
  const takes = list.data?.pages.flatMap((page) => page.items) ?? [];
  const changed = () => queryClient.invalidateQueries({ queryKey: recordingKeys.list(songId) });
  const onError = (error: unknown) => {
    notifyError(toApiError(error));
  };
  const patch = useMutation({
    mutationFn: ({ id, ...body }: { id: string; is_best?: boolean; role?: TakeRole }) =>
      patchTake(id, body),
    onSuccess: changed,
    onError,
  });
  const remove = useMutation({ mutationFn: deleteTake, onSuccess: changed, onError });
  const retry = useMutation({ mutationFn: retryTakeProcessing, onSuccess: changed, onError });

  function toggle(id: string) {
    setSelected((current) =>
      current.includes(id) ? current.filter((item) => item !== id) : [...current, id].slice(-2),
    );
  }

  const [first, second] = selected;
  return (
    <main className="mx-auto grid w-full max-w-4xl gap-6 px-4 py-6">
      <PageTitle parts={["Record", studio.song.title]} />
      <div className="flex flex-wrap items-center justify-between gap-3">
        <h1 className="type-display">Takes</h1>
        <div className="flex flex-wrap items-center gap-2">
          {first !== undefined && second !== undefined && (
            <Button asChild variant="secondary">
              <Link to={`/songs/${songId}/record/ab?a=${first}&b=${second}`}>Compare A/B</Link>
            </Button>
          )}
          {first !== undefined && second !== undefined && (
            <Button asChild variant="secondary">
              <Link to={`/songs/${songId}/record/compare?a=${first}&b=${second}`}>
                Compare delivery
              </Link>
            </Button>
          )}
          <Button asChild>
            <Link to={`/songs/${songId}/record/new`}>
              <Circle aria-hidden />
              Record
            </Link>
          </Button>
        </div>
      </div>
      <UploadTake songId={songId} beatId={studio.song.beat?.id ?? null} />
      {list.isPending ? (
        <div className="grid gap-2">
          {[0, 1, 2].map((index) => (
            <Skeleton key={`take-skeleton-${String(index)}`} className="h-16" />
          ))}
        </div>
      ) : list.isError ? (
        <ErrorState
          title="Couldn't load the takes"
          detail={messageForError(toApiError(list.error))}
          onRetry={() => void list.refetch()}
        />
      ) : takes.length === 0 ? (
        <EmptyState
          icon={Mic}
          title="No takes yet"
          description="Record over your beat or upload a vocal."
        />
      ) : (
        TAKE_ROLES.map((role) => {
          const group = takes
            .filter((take) => take.role === role)
            .sort((a, b) => Number(b.is_best) - Number(a.is_best));
          if (group.length === 0) {
            return null;
          }
          return (
            <section key={role} aria-label={ROLE_LABELS[role]} className="grid gap-2">
              <h2 className="type-heading">{ROLE_LABELS[role]}</h2>
              <ul className="grid gap-2">
                {group.map((take) => (
                  <li
                    key={take.id}
                    className="flex flex-wrap items-center gap-3 rounded-md border border-line bg-surface p-3"
                  >
                    <input
                      type="checkbox"
                      className="size-4 accent-ink"
                      aria-label={`Select ${take.name} to compare`}
                      checked={selected.includes(take.id)}
                      disabled={take.status !== "ready"}
                      onChange={() => {
                        toggle(take.id);
                      }}
                    />
                    <div className="min-w-0 flex-1">
                      <Link
                        to={`/songs/${songId}/record/takes/${take.id}`}
                        className="type-ui text-ink hover:underline"
                      >
                        {take.is_best && (
                          <Star aria-label="Best take" className="mr-1 inline size-4" />
                        )}
                        {take.name}
                      </Link>
                      <p className="type-label text-ink-soft">
                        {take.duration_ms === null
                          ? ""
                          : `${formatDuration(take.duration_ms / 1000)} · `}
                        {take.source === "recorded" ? "Recorded" : "Uploaded"}
                        {take.beat_id === null ? " · a cappella" : ""}
                      </p>
                    </div>
                    {take.status === "processing" && <Badge variant="neutral">Processing</Badge>}
                    {take.status === "failed" && (
                      <span className="type-label text-danger">
                        {FAILURE_TEXT[take.failure_code ?? "ingest_failed"] ??
                          FAILURE_TEXT.ingest_failed}
                      </span>
                    )}
                    {take.status === "failed" && take.failure_code === "ingest_failed" && (
                      <Button
                        size="dense"
                        variant="secondary"
                        onClick={() => {
                          retry.mutate(take.id);
                        }}
                      >
                        Retry
                      </Button>
                    )}
                    {take.status === "ready" && (
                      <Button
                        size="dense"
                        variant="ghost"
                        aria-pressed={take.is_best}
                        onClick={() => {
                          patch.mutate({ id: take.id, is_best: !take.is_best });
                        }}
                      >
                        {take.is_best ? "Unmark best" : "Mark best"}
                      </Button>
                    )}
                    <select
                      aria-label={`Role of ${take.name}`}
                      className={`${fieldClass} w-auto`}
                      value={take.role}
                      onChange={(event) => {
                        const next = TAKE_ROLES.find((item) => item === event.target.value);
                        if (next !== undefined) patch.mutate({ id: take.id, role: next });
                      }}
                    >
                      {TAKE_ROLES.map((item) => (
                        <option key={item} value={item}>
                          {ROLE_LABELS[item]}
                        </option>
                      ))}
                    </select>
                    <Button
                      size="dense"
                      variant="ghost"
                      onClick={() => {
                        remove.mutate(take.id);
                      }}
                    >
                      Delete
                    </Button>
                  </li>
                ))}
              </ul>
            </section>
          );
        })
      )}
    </main>
  );
}
