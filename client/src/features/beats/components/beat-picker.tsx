import { useInfiniteQuery, useMutation, useQuery } from "@tanstack/react-query";
import { Pause, Play, Sparkles } from "lucide-react";
import { use, useState } from "react";
import { Link } from "react-router";
import type { Beat } from "@barz/shared";
import { toApiError } from "@/shared/api/api-error";
import { messageForError } from "@/shared/api/error-message";
import { cn } from "@/shared/lib/utils";
import type { BeatPickerProps } from "@/shared/studio/slots";
import { useStudio } from "@/shared/studio/studio-context";
import { Badge } from "@/shared/ui/badge";
import { Button } from "@/shared/ui/button";
import { ErrorState } from "@/shared/ui/error-state";
import { LoadingBlock } from "@/shared/ui/loading-block";
import { rankWithAi } from "../api/beats-api";
import { beatListQuery, beatMatchesQuery } from "../api/beats-keys";
import { BeatPreviewContext } from "../lib/beat-preview-context";
import { BpmText } from "./beat-card";

const READY_BEATS = { status: "ready" } as const;

function Choice({
  beat,
  current,
  detail,
  onUse,
}: {
  beat: Beat;
  current: boolean;
  detail: React.ReactNode;
  onUse: (beatId: string) => void;
}) {
  const { saving_beat_id: savingId } = useStudio();
  const preview = use(BeatPreviewContext);
  const playing = preview?.playing_id === beat.id;
  return (
    <li className="grid gap-1 rounded-md border border-line p-3">
      <div className="flex items-center gap-2">
        {preview !== null && (
          <Button
            variant="secondary"
            size="icon-dense"
            className="shrink-0 rounded-full"
            aria-label={playing ? `Pause ${beat.title}` : `Play ${beat.title}`}
            disabled={beat.files.stream_id === null}
            onClick={() => {
              preview.toggle(beat);
            }}
          >
            {playing ? (
              <Pause className="fill-current" aria-hidden />
            ) : (
              <Play className="fill-current" aria-hidden />
            )}
          </Button>
        )}
        <span className="mr-auto min-w-0 truncate type-ui text-ink">{beat.title}</span>
        <span className="type-label text-ink-soft">
          <BpmText beat={beat} />
        </span>
      </div>
      {detail}
      <Button
        size="dense"
        variant={current ? "secondary" : "primary"}
        className="justify-self-start"
        disabled={current || savingId === beat.id}
        onClick={() => {
          onUse(beat.id);
        }}
      >
        {savingId === beat.id ? "Adding it…" : current ? "In use" : "Use this beat"}
      </Button>
    </li>
  );
}

function Matches({ value, onChange }: Pick<BeatPickerProps, "value" | "onChange">) {
  const studio = useStudio();
  const matches = useQuery(beatMatchesQuery(studio.song_id));
  const ranked = useMutation({ mutationFn: () => rankWithAi(studio.song_id) });
  if (matches.isPending) {
    return <LoadingBlock label="Finding beats that fit" />;
  }
  if (matches.isError) {
    return (
      <ErrorState
        title="Couldn't match beats"
        detail={messageForError(toApiError(matches.error))}
        onRetry={() => {
          void matches.refetch();
        }}
      />
    );
  }
  if (matches.data.items.length === 0) {
    return (
      <p className="type-body text-ink-soft">
        No ready beats yet.{" "}
        <Link to="/beats" className="underline">
          Upload one in Beats
        </Link>
        .
      </p>
    );
  }
  return (
    <div className="grid gap-3">
      <div className="flex flex-wrap items-center gap-2">
        <Button
          variant="secondary"
          size="dense"
          disabled={ranked.isPending}
          onClick={() => {
            ranked.mutate();
          }}
        >
          <Sparkles aria-hidden />
          {ranked.isPending ? "Ranking…" : "Rank with AI"}
        </Button>
        <span className="type-label text-ink-soft">Uses a little of today&apos;s AI budget.</span>
      </div>
      {ranked.error !== null && (
        <p role="alert" className="type-body text-danger">
          {messageForError(toApiError(ranked.error))} The rule ranking stays below.
        </p>
      )}
      <ol className="grid gap-2">
        {ranked.data === undefined
          ? matches.data.items.map((match) => (
              <Choice
                key={match.beat.id}
                beat={match.beat}
                current={value === match.beat.id}
                onUse={onChange}
                detail={
                  <div className="flex flex-wrap gap-1">
                    <Badge variant="neutral">Fit {Math.round(match.score)}</Badge>
                    {match.components
                      .filter((part) => part.score !== 50)
                      .slice(0, 3)
                      .map((part) => (
                        <Badge key={part.name} variant="outline" title={part.reason}>
                          {part.name} {part.score}
                        </Badge>
                      ))}
                  </div>
                }
              />
            ))
          : ranked.data.items.map((item) => (
              <Choice
                key={item.beat.id}
                beat={item.beat}
                current={value === item.beat.id}
                onUse={onChange}
                detail={
                  <p className="type-label text-ink-soft">
                    {item.ai_score === null
                      ? "Not scored by the AI."
                      : `AI ${String(item.ai_score)}: ${item.reason ?? ""}`}
                  </p>
                }
              />
            ))}
      </ol>
    </div>
  );
}

function Library({ value, onChange }: Pick<BeatPickerProps, "value" | "onChange">) {
  const list = useInfiniteQuery(beatListQuery(READY_BEATS));
  const beats = list.data?.pages.flatMap((page) => page.items) ?? [];
  if (list.isPending) {
    return <LoadingBlock label="Loading your beats" />;
  }
  return (
    <ol className="grid gap-2">
      {beats.map((beat) => (
        <Choice
          key={beat.id}
          beat={beat}
          current={value === beat.id}
          onUse={onChange}
          detail={null}
        />
      ))}
      {list.hasNextPage && (
        <Button
          variant="ghost"
          size="dense"
          onClick={() => {
            void list.fetchNextPage();
          }}
        >
          Load more
        </Button>
      )}
    </ol>
  );
}

// Beats ranked for this song, and the whole library.
export function BeatFinder({ value, onChange }: Pick<BeatPickerProps, "value" | "onChange">) {
  const [tab, setTab] = useState<"matches" | "library">("matches");
  return (
    <div className="grid content-start gap-4">
      <div role="tablist" aria-label="Find a beat" className="flex gap-1">
        {(["matches", "library"] as const).map((name) => (
          <button
            key={name}
            type="button"
            role="tab"
            aria-selected={tab === name}
            onClick={() => {
              setTab(name);
            }}
            className={cn(
              "min-h-9 rounded-sm px-3 type-ui",
              tab === name ? "bg-raised text-ink" : "text-ink-soft hover:text-ink",
            )}
          >
            {name === "matches" ? "Best fits" : "Library"}
          </button>
        ))}
      </div>
      <div role="tabpanel">
        {tab === "matches" ? (
          <Matches value={value} onChange={onChange} />
        ) : (
          <Library value={value} onChange={onChange} />
        )}
      </div>
    </div>
  );
}

// The studio's beat slot: the current beat, beats ranked for this song, and the whole library.
export function BeatPicker({ value, onChange, onClose }: BeatPickerProps) {
  const studio = useStudio();
  const current = studio.song.beat;
  return (
    <div className="flex h-full min-h-0 flex-col gap-4 overflow-y-auto p-4">
      <div className="flex items-center justify-between gap-2">
        <h2 className="type-heading">Beat</h2>
        <Button variant="ghost" size="dense" onClick={onClose}>
          Done
        </Button>
      </div>
      {current === null ? (
        <p className="type-body text-ink-soft">No beat yet. Pick one that fits the song.</p>
      ) : (
        <div className="flex items-center justify-between gap-2 rounded-md border border-line p-3">
          <span className="type-ui text-ink">{current.title}</span>
          <Button
            variant="ghost"
            size="dense"
            onClick={() => {
              onChange(null);
            }}
          >
            Remove
          </Button>
        </div>
      )}
      <BeatFinder value={value} onChange={onChange} />
    </div>
  );
}
