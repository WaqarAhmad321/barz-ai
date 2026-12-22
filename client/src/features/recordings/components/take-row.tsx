import { useQuery } from "@tanstack/react-query";
import { MoreHorizontal, Star } from "lucide-react";
import { useState } from "react";
import { Link } from "react-router";
import { TAKE_ROLES, type TakePage, type TakeRole } from "@barz/shared";
import { formatDuration } from "@/shared/audio/musical-time";
import { PeaksCanvas } from "@/shared/audio/peaks-canvas";
import { useElementWidth } from "@/shared/audio/use-element-width";
import { usePeaks } from "@/shared/audio/use-peaks";
import { cn } from "@/shared/lib/utils";
import { takeIsPlayable } from "@/shared/studio/lane-playback";
import { useStudioSession } from "@/shared/studio/studio-session";
import type { TickTone } from "@/shared/studio/tick-tone";
import {
  AlertDialog,
  AlertDialogAction,
  AlertDialogCancel,
  AlertDialogContent,
  AlertDialogDescription,
  AlertDialogFooter,
  AlertDialogHeader,
  AlertDialogTitle,
} from "@/shared/ui/alert-dialog";
import { Button } from "@/shared/ui/button";
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuLabel,
  DropdownMenuRadioGroup,
  DropdownMenuRadioItem,
  DropdownMenuSeparator,
  DropdownMenuTrigger,
} from "@/shared/ui/dropdown-menu";
import { WorkStatus } from "@/shared/ui/work-status";
import { takeAnalysisQuery } from "../api/recordings-api";
import { ROLE_LABELS } from "../lib/booth";
import { PlayTakeButton } from "./play-take-button";
import { summaryInsight, takeInsight, type InsightTick } from "../lib/take-insight";

export type TakeItem = TakePage["items"][number];

const FAILURE_TEXT: Record<string, string> = {
  audio_unreadable: "The file couldn't be read as audio.",
  no_audio_stream: "The file has no audio in it.",
  duration_out_of_range: "Takes must be 3 seconds to 10 minutes long.",
  ingest_failed: "Processing didn't finish. Try again.",
};

const KEEP_WORKING = "You can play it and keep working.";

const TICK_CLASS: Record<TickTone, string> = {
  on: "bg-ink-faint",
  early: "bg-timing-early",
  late: "bg-timing-late",
  unknown: "bg-control",
};

const TIME = new Intl.DateTimeFormat(undefined, { hour: "numeric", minute: "2-digit" });
const DAY = new Intl.DateTimeFormat(undefined, { day: "numeric", month: "short" });

function takenAt(iso: string): string {
  const date = new Date(iso);
  return date.toDateString() === new Date().toDateString() ? TIME.format(date) : DAY.format(date);
}

function TakeWaveform({ peaksId }: { peaksId: string | null }) {
  const [frame, setFrame] = useState<HTMLDivElement | null>(null);
  const width = useElementWidth(frame);
  const peaks = usePeaks(peaksId);
  return (
    <div ref={setFrame} className="flex h-6 items-center overflow-hidden">
      {peaks.kind === "ready" ? (
        <PeaksCanvas peaks={peaks.peaks} widthPx={width} />
      ) : peaks.kind === "error" ? (
        <span className="type-label text-ink-faint">Couldn&apos;t load the waveform.</span>
      ) : (
        <span aria-hidden className="h-px w-full bg-line" />
      )}
    </div>
  );
}

function InsightTicks({ ticks }: { ticks: readonly InsightTick[] }) {
  return (
    <div aria-hidden className="relative mr-0.5 h-3 border-b border-line">
      {ticks.map((tick) => (
        <span
          key={tick.id}
          className={cn("absolute bottom-0 h-2.5 w-0.5 rounded-full", TICK_CLASS[tick.tone])}
          style={{ left: `${String(tick.at * 100)}%` }}
        />
      ))}
    </div>
  );
}

// One line of what the analysis found. The lane's first take reads its full analysis for the bar
// that stands out; the others use the summary the list already carries.
function TakeInsightLine({ take, detailed }: { take: TakeItem; detailed: boolean }) {
  const ready = take.status === "ready" && take.analysis_status === "ready";
  const playable = takeIsPlayable(take, useStudioSession().local_take_ids);
  const analysis = useQuery({ ...takeAnalysisQuery(take.id), enabled: ready && detailed });
  if (take.status === "processing") {
    return (
      <WorkStatus
        label="Getting your take ready"
        since={take.created_at}
        {...(playable ? { note: KEEP_WORKING } : {})}
      />
    );
  }
  if (take.status === "failed") {
    return (
      <p className="type-label text-danger">
        {FAILURE_TEXT[take.failure_code ?? "ingest_failed"] ?? FAILURE_TEXT.ingest_failed}
      </p>
    );
  }
  if (take.analysis_status === "failed") {
    return (
      <p className="type-label text-ink-soft">Analysis failed. Open the take to run it again.</p>
    );
  }
  if (!ready) {
    return (
      <WorkStatus
        label={
          take.analysis_status === "running"
            ? "Checking timing and matching lyrics"
            : "Waiting to check timing"
        }
        since={take.created_at}
        note={KEEP_WORKING}
      />
    );
  }
  const full = analysis.data?.analysis ?? null;
  const insight =
    full !== null
      ? takeInsight(full)
      : take.analysis === null
        ? null
        : { text: summaryInsight(take.analysis), ticks: [] };
  if (insight === null) {
    return null;
  }
  return (
    <>
      <p className="type-label text-ink">{insight.text}</p>
      {insight.ticks.length > 0 && <InsightTicks ticks={insight.ticks} />}
    </>
  );
}

export interface TakeRowActions {
  readonly star: (starred: boolean) => void;
  readonly move: (role: TakeRole) => void;
  readonly remove: () => void;
  readonly retry: () => void;
}

export function TakeRow({
  take,
  songId,
  detailed,
  compare,
  actions,
}: {
  take: TakeItem;
  songId: string;
  detailed: boolean;
  // The compare picker's state for this take; null while the artist isn't picking.
  compare: { readonly picked: boolean; readonly toggle: () => void } | null;
  actions: TakeRowActions;
}) {
  const [confirmingDelete, setConfirmingDelete] = useState(false);
  const details = `/songs/${songId}/record/takes/${take.id}`;
  return (
    <li className="grid grid-cols-[2rem_minmax(0,1fr)] border-b border-line py-2.5">
      <div className="-mt-0.5 -ml-1.5">
        {compare !== null ? (
          <label className="flex size-8 cursor-pointer items-center justify-center">
            <input
              type="checkbox"
              className="size-4 accent-ink"
              aria-label={`Select ${take.name} to compare`}
              checked={compare.picked}
              disabled={take.status !== "ready"}
              onChange={compare.toggle}
            />
          </label>
        ) : (
          <Button
            variant="ghost"
            size="icon-dense"
            className="disabled:bg-transparent"
            aria-label={`Star ${take.name}`}
            aria-pressed={take.is_best}
            disabled={take.status !== "ready"}
            onClick={() => {
              actions.star(!take.is_best);
            }}
          >
            <Star className={cn(take.is_best && "fill-current text-ink")} aria-hidden />
          </Button>
        )}
      </div>
      <div className="grid min-w-0 gap-1">
        <div className="flex h-7 items-center gap-2">
          <Link to={details} className="truncate type-ui font-semibold text-ink hover:underline">
            {take.name}
          </Link>
          <span className="shrink-0 type-data text-ink-faint">
            {takenAt(take.created_at)}
            {take.source === "uploaded" ? " · uploaded" : ""}
            {take.beat_id === null ? " · a cappella" : ""}
          </span>
          <span className="ml-auto shrink-0 type-data text-ink-soft">
            {take.duration_ms === null ? "" : formatDuration(take.duration_ms / 1000)}
          </span>
          <DropdownMenu>
            <DropdownMenuTrigger asChild>
              <Button
                variant="ghost"
                size="icon-dense"
                className="-mr-1.5"
                aria-label={`Options for ${take.name}`}
              >
                <MoreHorizontal aria-hidden />
              </Button>
            </DropdownMenuTrigger>
            <DropdownMenuContent align="end">
              <DropdownMenuItem asChild>
                <Link to={details}>Open details</Link>
              </DropdownMenuItem>
              {take.status === "ready" && (
                <DropdownMenuItem asChild>
                  <Link to={`${details}/edit`}>Edit</Link>
                </DropdownMenuItem>
              )}
              <DropdownMenuSeparator />
              <DropdownMenuLabel>Lane</DropdownMenuLabel>
              <DropdownMenuRadioGroup
                value={take.role}
                onValueChange={(value) => {
                  const next = TAKE_ROLES.find((item) => item === value);
                  if (next !== undefined && next !== take.role) actions.move(next);
                }}
              >
                {TAKE_ROLES.map((role) => (
                  <DropdownMenuRadioItem key={role} value={role}>
                    {ROLE_LABELS[role]}
                  </DropdownMenuRadioItem>
                ))}
              </DropdownMenuRadioGroup>
              <DropdownMenuSeparator />
              <DropdownMenuItem
                variant="destructive"
                onSelect={() => {
                  setConfirmingDelete(true);
                }}
              >
                Delete
              </DropdownMenuItem>
            </DropdownMenuContent>
          </DropdownMenu>
        </div>
        {take.status !== "failed" && (
          <div className="flex items-center gap-2">
            <PlayTakeButton take={take} />
            <div className="min-w-0 flex-1">
              <TakeWaveform peaksId={take.files.peaks_id} />
            </div>
          </div>
        )}
        <TakeInsightLine take={take} detailed={detailed} />
        {take.status === "failed" && take.failure_code === "ingest_failed" && (
          <Button
            size="dense"
            variant="secondary"
            className="justify-self-start"
            onClick={actions.retry}
          >
            Retry
          </Button>
        )}
      </div>
      <AlertDialog open={confirmingDelete} onOpenChange={setConfirmingDelete}>
        <AlertDialogContent>
          <AlertDialogHeader>
            <AlertDialogTitle>Delete “{take.name}”?</AlertDialogTitle>
            <AlertDialogDescription>
              The recording and its analysis go for good. If a mix uses this take, remove it from
              the mix first.
            </AlertDialogDescription>
          </AlertDialogHeader>
          <AlertDialogFooter>
            <AlertDialogCancel>Keep it</AlertDialogCancel>
            <AlertDialogAction destructive onClick={actions.remove}>
              Delete take
            </AlertDialogAction>
          </AlertDialogFooter>
        </AlertDialogContent>
      </AlertDialog>
    </li>
  );
}
