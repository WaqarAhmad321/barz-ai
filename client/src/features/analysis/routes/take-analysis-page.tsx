import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { RefreshCw } from "lucide-react";
import { useMemo, useState } from "react";
import { Link, useParams } from "react-router";
import { takeOffsetMs, type Take, type TakeAnalysis, type TakeAnalysisState } from "@barz/shared";
import { PageTitle } from "@/shared/a11y/page-title";
import { toApiError } from "@/shared/api/api-error";
import { messageForError } from "@/shared/api/error-message";
import { resumeAudioContext } from "@/shared/audio/audio-context";
import { useTransport, useTransportState } from "@/shared/audio/transport-context";
import { TransportProvider } from "@/shared/audio/transport-provider";
import { useDecoded } from "@/shared/audio/use-decoded";
import { useTakePlayback } from "@/shared/audio/use-take-playback";
import { useShortcut } from "@/shared/shortcuts/shortcuts-context";
import { useStudio } from "@/shared/studio/studio-context";
import { Button } from "@/shared/ui/button";
import { ErrorState } from "@/shared/ui/error-state";
import { JobProgress } from "@/shared/ui/job-progress";
import { LoadingBlock } from "@/shared/ui/loading-block";
import { notifyError } from "@/shared/ui/notify";
import { ToggleGroup, ToggleGroupItem } from "@/shared/ui/toggle-group";
import {
  analysedTakeQuery,
  analysisKeys,
  beatGridQuery,
  isRunning,
  reanalyseTake,
  takeAnalysisQuery,
  takeBeatQuery,
} from "../api/analysis-api";
import { BarDrawer } from "../components/bar-drawer";
import { DeliveryMap } from "../components/delivery-map";
import { DeliveryTable } from "../components/delivery-table";
import { MetricCards } from "../components/metric-cards";
import {
  fallbackNote,
  offsetOf,
  PROGRESS_STEPS,
  rowSpan,
  stageLabel,
  staleNote,
  type PerformedBar,
} from "../lib/delivery";

const MS_PER_SECOND = 1000;
const ROLE_LABELS: Record<Take["role"], string> = {
  main: "Main",
  double: "Double",
  adlib: "Ad-lib",
};

function Banner({ children }: { readonly children: React.ReactNode }) {
  return (
    <p
      role="status"
      className="rounded-md border border-line bg-surface px-3 py-2 type-body text-ink"
    >
      {children}
    </p>
  );
}

function Progress({ state }: { readonly state: TakeAnalysisState }) {
  const stage = state.progress?.stage ?? "signal";
  if (stage === "waiting_for_beat") {
    return <Banner>{stageLabel(stage)}. Timing starts as soon as the beat's grid is ready.</Banner>;
  }
  return (
    <JobProgress
      steps={PROGRESS_STEPS}
      currentStepId={stage === "analyze" ? "signal" : stage}
      status="running"
      fraction={state.progress === null ? null : state.progress.percent / 100}
    />
  );
}

// Plays a bar from one beat before it, or loops it, on the shared transport.
function useBarPlayback(take: Take, analysis: TakeAnalysis, beats: readonly number[]) {
  const transport = useTransport();
  const beat = useQuery({ ...takeBeatQuery(take.beat_id ?? ""), enabled: take.beat_id !== null });
  const beatAudio = useDecoded(beat.data?.files.sync_id ?? null);
  const takeAudio = useDecoded(take.files.sync_id);
  const offsetMs = takeOffsetMs(take.timing);
  const takes = useMemo(
    () =>
      takeAudio.data === undefined
        ? []
        : [{ id: take.id, buffer: takeAudio.data, offsetMs, gain: 1, muted: false }],
    [take.id, takeAudio.data, offsetMs],
  );
  const { shiftSeconds } = useTakePlayback(beatAudio.data ?? null, 0.8, takes);
  const ready =
    takeAudio.data !== undefined && (take.beat_id === null || beatAudio.data !== undefined);
  const wordsOffset = analysis.words.length > 0 ? offsetOf(analysis.words) : offsetMs;

  function region(bar: PerformedBar) {
    const span = rowSpan(bar, wordsOffset, beats);
    const preRoll = span.beatMs ?? 0;
    return {
      start: Math.max(0, (span.startMs - preRoll) / MS_PER_SECOND + shiftSeconds),
      end: span.endMs / MS_PER_SECOND + shiftSeconds,
    };
  }

  return {
    ready,
    play: (bar: PerformedBar) => {
      transport.setLoop(null);
      transport.seek(region(bar).start);
      void resumeAudioContext().then(() => transport.play());
    },
    loop: (bar: PerformedBar) => {
      const { start, end } = region(bar);
      transport.setLoop({ start, end });
      transport.seek(start);
      void resumeAudioContext().then(() => transport.play());
    },
  };
}

function Result({
  take,
  analysis,
  beats,
  lyricOf,
}: {
  readonly take: Take;
  readonly analysis: TakeAnalysis;
  readonly beats: readonly number[];
  readonly lyricOf: (ref: string) => string | null;
}) {
  const transport = useTransport();
  const { status } = useTransportState();
  const [view, setView] = useState<"map" | "list">("map");
  const [selected, setSelected] = useState(0);
  const [open, setOpen] = useState<number | null>(null);
  const playback = useBarPlayback(take, analysis, beats);
  const offsetMs = analysis.words.length > 0 ? offsetOf(analysis.words) : takeOffsetMs(take.timing);
  const selectedBar = analysis.bars[selected];
  const openBar = open === null ? null : (analysis.bars[open] ?? null);
  const fallback = fallbackNote(analysis);

  useShortcut({
    keys: "space",
    scope: "Take analysis",
    description: "Play or pause",
    enabled: playback.ready,
    handler: () => {
      if (status === "playing") {
        transport.pause();
        return;
      }
      void resumeAudioContext().then(() => transport.play());
    },
  });
  useShortcut({
    keys: "l",
    scope: "Take analysis",
    description: "Loop the selected bar",
    enabled: playback.ready && selectedBar !== undefined,
    handler: () => {
      if (selectedBar !== undefined) playback.loop(selectedBar);
    },
  });

  return (
    <div className="grid gap-6">
      {fallback !== null && <Banner>{fallback}</Banner>}
      {analysis.timing_skipped_reason === "no_beat" && (
        <Banner>
          No beat grid, so timing against the beat is hidden.{" "}
          <Link to={`../takes/${take.id}`} relative="path" className="underline">
            Link the beat this was recorded on
          </Link>
          .
        </Banner>
      )}
      {analysis.grid_source === "estimated_from_take" && (
        <Banner>Timing uses a grid estimated from the take itself, since it has no beat.</Banner>
      )}
      <section aria-label="Delivery" className="grid gap-3">
        <div className="flex flex-wrap items-center justify-between gap-2">
          <h2 className="type-title">Delivery</h2>
          <ToggleGroup
            type="single"
            value={view}
            aria-label="View"
            onValueChange={(value) => {
              if (value === "map" || value === "list") setView(value);
            }}
          >
            <ToggleGroupItem value="map">Map</ToggleGroupItem>
            <ToggleGroupItem value="list">List</ToggleGroupItem>
          </ToggleGroup>
        </div>
        {analysis.bars.length === 0 ? (
          <p className="type-body text-ink-soft">No bars were found in this take.</p>
        ) : view === "map" ? (
          <DeliveryMap
            analysis={analysis}
            beats={beats}
            offsetMs={offsetMs}
            selected={selected}
            onSelect={setSelected}
            onOpen={setOpen}
          />
        ) : (
          <DeliveryTable
            analysis={analysis}
            onOpen={(index) => {
              setSelected(index);
              setOpen(index);
            }}
          />
        )}
        {analysis.alignment.skipped_bar_refs.length > 0 && (
          <p className="type-body text-ink-soft">
            Not performed:{" "}
            {analysis.alignment.skipped_bar_refs.map((ref) => lyricOf(ref) ?? ref).join(" / ")}
          </p>
        )}
      </section>
      <MetricCards analysis={analysis} />
      <BarDrawer
        analysis={analysis}
        bar={openBar}
        index={open ?? 0}
        lyric={openBar === null ? null : lyricOf(openBar.ref)}
        onClose={() => {
          setOpen(null);
        }}
        onPlay={playback.play}
        onLoop={playback.loop}
      />
    </div>
  );
}

function TakeAnalysisView({ takeId }: { readonly takeId: string }) {
  const studio = useStudio();
  const queryClient = useQueryClient();
  const take = useQuery(analysedTakeQuery(takeId));
  const state = useQuery(takeAnalysisQuery(takeId));
  const beatId = take.data?.beat_id ?? null;
  const beatGrid = useQuery({ ...beatGridQuery(beatId ?? ""), enabled: beatId !== null });
  const reanalyse = useMutation({
    mutationFn: () => reanalyseTake(takeId),
    onSuccess: () => queryClient.invalidateQueries({ queryKey: analysisKeys.take(takeId) }),
    onError: (error) => {
      notifyError(toApiError(error));
    },
  });

  const lyricOf = useMemo(() => {
    const texts = new Map(
      studio.draft.sections.flatMap((section) =>
        section.bars.map((bar) => [bar.id, bar.text] as const),
      ),
    );
    return (ref: string) => texts.get(ref) ?? null;
  }, [studio.draft]);

  if (take.isPending || state.isPending) {
    return <LoadingBlock label="Loading the analysis" />;
  }
  if (take.data === undefined || state.data === undefined) {
    return (
      <ErrorState
        title="Couldn't load the analysis"
        detail={messageForError(toApiError(take.error ?? state.error))}
        onRetry={() => {
          void take.refetch();
          void state.refetch();
        }}
      />
    );
  }
  const current = state.data;
  const analysis = current.analysis;
  const running = isRunning(current);
  const stale = running ? staleNote(current.stale_reasons) : null;
  const grid =
    analysis?.grid_source === "estimated_from_take"
      ? (analysis.take_tempo?.beats_ms ?? [])
      : (beatGrid.data?.analysis?.grid.beats_ms ?? []);

  return (
    <>
      <PageTitle parts={["Analysis", take.data.name, studio.song.title]} />
      <header className="flex flex-wrap items-start justify-between gap-3">
        <div className="grid gap-1">
          <h1 className="type-display">{take.data.name}</h1>
          <p className="type-data text-ink-soft">
            {ROLE_LABELS[take.data.role]}
            {analysis === null ? "" : ` · Analyser ${analysis.analyzer_version}`}
          </p>
        </div>
        <div className="flex items-center gap-2">
          <Link to={`../takes/${take.data.id}`} relative="path" className="type-ui underline">
            Take
          </Link>
          <Button
            variant="secondary"
            disabled={running || reanalyse.isPending || take.data.status !== "ready"}
            onClick={() => {
              reanalyse.mutate();
            }}
          >
            <RefreshCw aria-hidden />
            Re-analyse
          </Button>
        </div>
      </header>
      <div className="mt-4 grid gap-4">
        {take.data.status !== "ready" && (
          <Banner>The take is still processing. Analysis starts when it's ready.</Banner>
        )}
        {running && <Progress state={current} />}
        {stale !== null && <Banner>{stale}</Banner>}
        {current.status === "failed" && (
          <ErrorState
            title="Couldn't analyse this take"
            detail="Something went wrong while listening to it. Try again."
            onRetry={() => {
              reanalyse.mutate();
            }}
          />
        )}
        {analysis !== null && (
          <div className={running ? "opacity-60" : undefined}>
            <Result take={take.data} analysis={analysis} beats={grid} lyricOf={lyricOf} />
          </div>
        )}
      </div>
    </>
  );
}

export function TakeAnalysisPage() {
  const { takeId = "" } = useParams();
  return (
    <TransportProvider>
      <TakeAnalysisView key={takeId} takeId={takeId} />
    </TransportProvider>
  );
}
