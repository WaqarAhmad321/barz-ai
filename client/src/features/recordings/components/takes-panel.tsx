import { useInfiniteQuery, useMutation, useQueryClient } from "@tanstack/react-query";
import { Layers, MessageCircle, Mic, type LucideIcon } from "lucide-react";
import { useState } from "react";
import { Link } from "react-router";
import { TAKE_ROLES, type TakeRole } from "@barz/shared";
import { toApiError } from "@/shared/api/api-error";
import { messageForError } from "@/shared/api/error-message";
import { useStudio } from "@/shared/studio/studio-context";
import { Button } from "@/shared/ui/button";
import { EmptyState } from "@/shared/ui/empty-state";
import { ErrorState } from "@/shared/ui/error-state";
import { Skeleton } from "@/shared/ui/skeleton";
import { notifyError } from "@/shared/ui/notify";
import {
  deleteTake,
  patchTake,
  recordingKeys,
  retryTakeProcessing,
  takesQuery,
} from "../api/recordings-api";
import { laneTakes, ROLE_LABELS, withPendingChanges } from "../lib/booth";
import { PlayMainTake } from "./play-take-button";
import { TakeRow } from "./take-row";
import { UploadTake } from "./upload-take";

const ROLE_ICONS: Record<TakeRole, LucideIcon> = {
  main: Mic,
  double: Layers,
  adlib: MessageCircle,
};

// The song's takes beside the booth, by lane: star, listen to, compare, move, delete, upload.
export function TakesPanel() {
  const studio = useStudio();
  const songId = studio.song_id;
  const queryClient = useQueryClient();
  const list = useInfiniteQuery(takesQuery(songId));
  const [comparing, setComparing] = useState(false);
  const [selected, setSelected] = useState<readonly string[]>([]);
  const saved = list.data?.pages.flatMap((page) => page.items) ?? [];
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
  const remove = useMutation({
    mutationFn: deleteTake,
    onSuccess: (_, id) => {
      setSelected((current) => current.filter((item) => item !== id));
      return changed();
    },
    onError,
  });
  const retry = useMutation({ mutationFn: retryTakeProcessing, onSuccess: changed, onError });

  // A star, a lane move and a delete show on the press; the list catches up behind them.
  const takes = withPendingChanges(
    saved,
    patch.isPending ? patch.variables : null,
    remove.isPending ? remove.variables : null,
  );

  function toggle(id: string) {
    setSelected((current) =>
      current.includes(id) ? current.filter((item) => item !== id) : [...current, id].slice(-2),
    );
  }

  const mainTake = laneTakes(takes, "main").find((take) => take.status !== "failed") ?? null;
  const [first, second] = selected;
  const pair = first !== undefined && second !== undefined ? `a=${first}&b=${second}` : null;
  return (
    <section
      aria-labelledby="takes-heading"
      className="flex min-h-0 min-w-0 flex-1 flex-col gap-3 @min-[1100px]:-mr-3"
    >
      <header className="grid gap-0.5 @min-[1100px]:pr-3">
        <div className="flex flex-wrap items-center gap-1">
          <h2 id="takes-heading" className="mr-auto type-heading">
            Takes
          </h2>
          {(comparing || takes.filter((take) => take.status === "ready").length > 1) && (
            <Button
              variant={comparing ? "secondary" : "ghost"}
              size="dense"
              aria-label="Compare takes"
              aria-pressed={comparing}
              onClick={() => {
                setComparing(!comparing);
                setSelected([]);
              }}
            >
              Compare
            </Button>
          )}
          <UploadTake songId={songId} beatId={studio.song.beat?.id ?? null} />
        </div>
        <p className="type-label text-ink-soft">
          {comparing ? "Pick two takes to compare." : "Star one per lane. It goes to the console."}
        </p>
        {mainTake !== null && !comparing && (
          <div className="pt-2">
            <PlayMainTake take={mainTake} />
          </div>
        )}
        {pair !== null && (
          <div className="flex gap-2 pt-2">
            <Button asChild variant="secondary" size="dense">
              <Link to={`/songs/${songId}/record/ab?${pair}`}>Compare A/B</Link>
            </Button>
            <Button asChild variant="secondary" size="dense">
              <Link to={`/songs/${songId}/record/compare?${pair}`}>Compare delivery</Link>
            </Button>
          </div>
        )}
      </header>
      <div className="flex min-h-0 flex-col gap-5 [scrollbar-width:thin] @min-[1100px]:overflow-y-auto @min-[1100px]:pr-3">
        {list.isPending ? (
          <div className="grid gap-2" role="status">
            <span className="sr-only">Loading the takes</span>
            {[0, 1, 2].map((index) => (
              <Skeleton key={`take-skeleton-${String(index)}`} className="h-20" />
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
            const lane = laneTakes(takes, role);
            const Icon = ROLE_ICONS[role];
            return lane.length === 0 ? null : (
              <section key={role} aria-label={ROLE_LABELS[role]}>
                <h3 className="flex items-center gap-1.5 type-label text-ink-soft">
                  <Icon className="size-3.5" aria-hidden />
                  {ROLE_LABELS[role]}
                </h3>
                <ul>
                  {lane.map((take, index) => (
                    <TakeRow
                      key={take.id}
                      take={take}
                      songId={songId}
                      detailed={index === 0}
                      compare={
                        comparing
                          ? {
                              picked: selected.includes(take.id),
                              toggle: () => {
                                toggle(take.id);
                              },
                            }
                          : null
                      }
                      actions={{
                        star: (starred) => {
                          patch.mutate({ id: take.id, is_best: starred });
                        },
                        move: (next) => {
                          patch.mutate({ id: take.id, role: next });
                        },
                        remove: () => {
                          remove.mutate(take.id);
                        },
                        retry: () => {
                          retry.mutate(take.id);
                        },
                      }}
                    />
                  ))}
                </ul>
              </section>
            );
          })
        )}
      </div>
    </section>
  );
}
