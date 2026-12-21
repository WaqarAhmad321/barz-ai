import { useQuery } from "@tanstack/react-query";
import { CircleCheck, ShieldAlert } from "lucide-react";
import { useState } from "react";
import { STEM_RIGHTS_NOTE, type StemSplit } from "@barz/shared";
import { PageTitle } from "@/shared/a11y/page-title";
import { useStudio } from "@/shared/studio/studio-context";
import { useStudioSession } from "@/shared/studio/studio-session";
import { Button } from "@/shared/ui/button";
import { ErrorState } from "@/shared/ui/error-state";
import { LoadingBlock } from "@/shared/ui/loading-block";
import { songTakesQuery, splitsQuery } from "../api/stems-api";
import { SplitList } from "../components/split-list";
import { SplitProgress } from "../components/split-progress";
import { SplitStart } from "../components/split-start";
import { StemPlayer } from "../components/stem-player";
import { contextLine, isWorking, splittableTakes, stemsHeading } from "../lib/stems";

// The Stems step (app-ui.md → Studio v2 → Stems page): split a song or a take, watch it run,
// play the four stems on the shell transport and make something from them.
export function StemsPage() {
  const studio = useStudio();
  const session = useStudioSession();
  const splits = useQuery(splitsQuery());
  const takes = useQuery(songTakesQuery(studio.song_id));
  const [startedId, setStartedId] = useState<string | null>(null);
  const items = splits.data?.items ?? [];
  const takeItems = takes.data?.items ?? [];
  const working = items.filter(isWorking);
  // The list's copy is the fresh one (a new beat or cleaned take shows on it).
  const openSplit = items.find((split) => split.id === session.open_split?.id) ?? null;
  const started = items.find((split) => split.id === startedId);
  const justFinished = started?.status === "ready" && openSplit?.id !== started.id ? started : null;

  const open = (split: StemSplit) => {
    session.openSplit(split);
    setStartedId(null);
  };

  return (
    <div className="mx-auto flex w-full max-w-4xl flex-col gap-8 px-2 py-4 md:px-8 md:py-8">
      <PageTitle parts={["Stems", studio.song.title]} />
      <article
        aria-labelledby="stems-heading"
        className="flex flex-col gap-5 rounded-md border border-line bg-surface px-3 py-6 shadow-sm md:px-8 md:py-8"
      >
        <header className="flex flex-col gap-2">
          <p className="type-data text-ink-faint">{contextLine(items, splits.dataUpdatedAt)}</p>
          <h1 id="stems-heading" lang="ur-Latn" className="type-display text-ink">
            {stemsHeading({ working: working.length > 0, open: openSplit !== null })}
          </h1>
        </header>
        <p role="note" className="flex items-start gap-2 type-body text-ink-soft">
          <ShieldAlert className="mt-0.5 size-4 shrink-0" aria-hidden />
          {STEM_RIGHTS_NOTE}
        </p>

        {working.map((split) => (
          <SplitProgress key={split.id} split={split} />
        ))}

        {justFinished !== null && (
          <div
            role="status"
            className="flex flex-wrap items-center justify-between gap-3 rounded-md border border-line bg-page p-4"
          >
            <span className="flex items-center gap-2 type-body text-ink">
              <CircleCheck className="size-4 text-success" aria-hidden />“{justFinished.title}” is
              split into four stems.
            </span>
            <Button
              variant="ink"
              onClick={() => {
                open(justFinished);
              }}
            >
              Open the stems
            </Button>
          </div>
        )}

        {openSplit !== null && (
          <StemPlayer
            key={openSplit.id}
            split={openSplit}
            songId={studio.song_id}
            takes={takeItems}
            onClose={() => {
              session.openSplit(null);
            }}
          />
        )}

        <SplitStart
          takes={splittableTakes(takeItems)}
          busy={working.length > 0}
          onStarted={(split) => {
            setStartedId(split.id);
          }}
        />
      </article>

      {splits.isPending && <LoadingBlock label="Loading your splits" />}
      {splits.isError && splits.data === undefined && (
        <ErrorState
          title="Couldn't load your splits"
          detail="Check your connection and try again."
          retrying={splits.isFetching}
          onRetry={() => {
            void splits.refetch();
          }}
        />
      )}
      {items.length > 0 && (
        <SplitList
          splits={items}
          takes={takeItems}
          openId={openSplit?.id ?? null}
          onOpen={open}
          onDeleted={(split) => {
            if (split.id === session.open_split?.id) {
              session.openSplit(null);
            }
          }}
        />
      )}
    </div>
  );
}
