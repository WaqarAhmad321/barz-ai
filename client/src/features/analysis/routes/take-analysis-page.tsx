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
  isRunningStatus,
  reanalyseTake,
  takeAnalysisQuery,
} from "../api/analysis-api";
import { useBarPlayback } from "../api/use-bar-playback";
import { AnalysisPage } from "../components/analysis-page";
import { Banner } from "../components/banner";
import { BarDrawer } from "../components/bar-drawer";
import { DeliveryMap } from "../components/delivery-map";
import { DeliveryTable } from "../components/delivery-table";
import { FeedbackPanel } from "../components/feedback-panel";
import { MetricCards } from "../components/metric-cards";
import { NoAnalysis } from "../components/no-analysis";
import { fallbackNote, offsetOf, PROGRESS_STEPS, stageLabel, staleNote } from "../lib/delivery";

const ROLE_LABELS: Record<Take["role"], string> = {
  main: "Main",
  double: "Double",
  adlib: "Ad-lib",
};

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
  const entries = useMemo(() => [{ take, analysis }], [take, analysis]);
  const playback = useBarPlayback(take.beat_id, entries, beats);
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
      if (selectedBar !== undefined) playback.loop(take.id, selectedBar);
    },
  });

  return (
    <div className="grid gap-8">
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
      <FeedbackPanel
        takeId={take.id}
        analysis={analysis}
        onSelectBar={(index) => {
          setSelected(index);
          setOpen(index);
        }}
      />
      <BarDrawer
        analysis={analysis}
        bar={openBar}
        index={open ?? 0}
        lyric={openBar === null ? null : lyricOf(openBar.ref)}
        onClose={() => {
          setOpen(null);
        }}
        onPlay={(bar) => {
          playback.play(take.id, bar);
        }}
        onLoop={(bar) => {
          playback.loop(take.id, bar);
        }}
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
  const missing = current.status === "failed" || analysis === null;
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
        <div className="flex items-center gap-4">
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
      <div className="mt-6 grid gap-6">
        {take.data.status === "processing" && (
          <Banner>The take is still processing. Analysis starts when it's ready.</Banner>
        )}
        {take.data.status === "failed" && (
          <Banner>
            This take couldn't be processed, so there's nothing to analyse.{" "}
            <Link to={`../takes/${take.data.id}`} relative="path" className="underline">
              Open the take
            </Link>
            .
          </Banner>
        )}
        {running && <Progress state={current} />}
        {stale !== null && <Banner>{stale}</Banner>}
        {take.data.status === "ready" && !isRunningStatus(current.status) && missing && (
          <NoAnalysis
            status={current.status}
            pending={reanalyse.isPending}
            onAnalyse={() => {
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
      <AnalysisPage>
        <TakeAnalysisView key={takeId} takeId={takeId} />
      </AnalysisPage>
    </TransportProvider>
  );
}
