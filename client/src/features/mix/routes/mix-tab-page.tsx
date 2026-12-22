import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { ChevronUp, Download, MessageSquare, Pause, Play, Repeat, Sparkles } from "lucide-react";
import { useEffect, useRef, useState } from "react";
import {
  MIX_STYLES,
  STEM_NAMES,
  type ControlPatch,
  type Mix,
  type MixPresets,
  type Render,
  type RenderRequest,
  type Take,
} from "@barz/shared";
import { lanePlayback } from "@/shared/studio/lane-playback";
import { PageTitle } from "@/shared/a11y/page-title";
import { queryKeyRoots } from "@/shared/api/query-keys";
import { useTransport, useTransportState } from "@/shared/audio/transport-context";
import { useMediaQuery } from "@/shared/lib/use-media-query";
import { toApiError } from "@/shared/api/api-error";
import { messageForError } from "@/shared/api/error-message";
import { PeaksWaveform, type TimeRange } from "@/shared/audio/peaks-waveform";
import { usePeaks } from "@/shared/audio/use-peaks";
import { useShortcut } from "@/shared/shortcuts/shortcuts-context";
import { useLaneMix, type LaneId } from "@/shared/studio/lane-mix";
import { useStudio } from "@/shared/studio/studio-context";
import { songMixQuery } from "@/shared/studio/song-mix";
import { useStudioSession } from "@/shared/studio/studio-session";
import { takeSettling } from "@/shared/studio/take-settling";
import { useStepAction } from "@/shared/studio/use-step-action";
import { AbToggle } from "@/shared/ui/ab-toggle";
import { Button } from "@/shared/ui/button";
import { ErrorState } from "@/shared/ui/error-state";
import { LoadingBlock } from "@/shared/ui/loading-block";
import { notifyError } from "@/shared/ui/notify";
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "@/shared/ui/select";
import { Switch } from "@/shared/ui/switch";
import { Tabs, TabsContent, TabsList, TabsTrigger } from "@/shared/ui/tabs";
import { Label } from "@/shared/ui/label";
import { SlidersVertical } from "lucide-react";
import {
  addTrack,
  applyUserPreset,
  latestMixQuery,
  mixBeatQuery,
  mixKeys,
  presetsQuery,
  removeTrack,
  renderQuery,
  requestFeedback,
  requestRender,
  rerunAuto,
  restoreMaster,
  songTakesQuery,
} from "../api/mix-api";
import { useComparePlayer } from "../api/use-compare-player";
import { LivePlayback } from "../components/live-playback";
import { MyPresets } from "../components/my-presets";
import { SpectrumView } from "../live";
import { useMixEditor } from "../api/use-mix-editor";
import { usePreviews } from "../api/use-previews";
import { BeatStrip } from "../components/bus-strips";
import {
  ConsoleSheet,
  DockedConsole,
  MasterSection,
  type ConsoleActions,
} from "../components/console";
import { FeedbackDrawer } from "../components/drawers";
import { EffectsRack } from "../components/effects-rack";
import { ExportDialog } from "../components/export-dialog";
import { MixEffects } from "../components/mix-effects";
import { AddTake, StarredTakeNotices } from "../components/mix-takes";
import { NoMixYet, NothingToMix } from "../components/no-mix-yet";
import { TrackStrip } from "../components/track-strip";
import {
  EFFECTS_RACK_ID,
  RENDER_MIX_ROW,
  consoleStrips,
  laneTrims,
  monitoredMix,
  previewSolo,
  stageAnchorId,
} from "../lib/console-strips";
import { levelMatchText } from "../lib/level-match";
import { MIX_HEADING, mixContextLine, mixLoudnessText } from "../lib/mix-page";
import { starredOutside, unusedTakes, type StarredOutside } from "../lib/mix-takes";
import { renderStageText } from "../lib/render-status";

const MS_PER_SECOND = 1000;
const PREVIEW_MS = 20_000;
const RANGE_MIN_MS = 5_000;
const RANGE_MAX_MS = 60_000;
const AUTO_PREVIEW_AFTER_SAVE_MS = 400;
const FADER_STEP_DB = 0.5;
const NUDGE_STEP_MS = 5;
const WIDE_QUERY = "(min-width: 900px)";
const STYLE_LABELS: Record<(typeof MIX_STYLES)[number], string> = {
  clean: "Clean",
  trap: "Trap",
  drill: "Drill",
  boom_bap: "Boom-bap",
  lofi: "Lo-fi",
};

type Tab = "enhance" | "mix";

// A 5–60 s window: the dragged loop if there is one, else 20 s around the playhead.
function previewWindow(loop: TimeRange | null, playheadMs: number, lengthMs: number) {
  if (loop !== null) {
    const start = Math.round(loop.start * MS_PER_SECOND);
    const end = Math.round(loop.end * MS_PER_SECOND);
    const span = Math.min(RANGE_MAX_MS, Math.max(RANGE_MIN_MS, end - start));
    const clampedStart = Math.max(0, Math.min(start, lengthMs - span));
    return { start_ms: clampedStart, end_ms: clampedStart + span };
  }
  const span = Math.min(PREVIEW_MS, Math.max(RANGE_MIN_MS, lengthMs));
  const start = Math.max(0, Math.min(playheadMs - span / 2, lengthMs - span));
  return { start_ms: Math.round(start), end_ms: Math.round(start + span) };
}

function pendingLabel(item: Render): string {
  if (item.kind === "master") return "Master";
  if (item.range !== null) return "Preview";
  return item.variant === "bypass" ? "Full mix, before" : "Full mix";
}

function Lane({
  label,
  peaksId,
  position,
  onSeek,
  selection,
  onSelectionChange,
}: {
  readonly label: string;
  readonly peaksId: string | null;
  readonly position: number;
  readonly onSeek: (seconds: number) => void;
  readonly selection?: TimeRange | null;
  readonly onSelectionChange?: (range: TimeRange | null) => void;
}) {
  const state = usePeaks(peaksId);
  return (
    <PeaksWaveform
      label={label}
      height={64}
      state={state}
      positionSeconds={position}
      onSeek={onSeek}
      {...(selection === undefined ? {} : { selection })}
      {...(onSelectionChange === undefined ? {} : { onSelectionChange })}
    />
  );
}

function Mixer({
  mix: serverMix,
  presets,
  takes,
  songId,
  songTitle,
}: {
  readonly mix: Mix;
  readonly presets: MixPresets;
  readonly takes: ReadonlyMap<string, Take>;
  readonly songId: string;
  readonly songTitle: string;
}) {
  const queryClient = useQueryClient();
  const session = useStudioSession();
  const lanes = useLaneMix();
  const transport = useTransport();
  const shellPlaying = useTransportState().status === "playing";
  const wide = useMediaQuery(WIDE_QUERY);
  const [tab, setTab] = useState<Tab>("enhance");
  const [selected, setSelected] = useState<string | null>(serverMix.tracks[0]?.id ?? null);
  const [loopRange, setLoopRange] = useState<TimeRange | null>(null);
  const [playheadMs, setPlayheadMs] = useState(0);
  const [autoPreview, setAutoPreview] = useState(true);
  const [liveMode, setLiveMode] = useState(false);
  const [feedbackOpen, setFeedbackOpen] = useState(false);
  const [exportOpen, setExportOpen] = useState(false);
  const [consoleDocked, setConsoleDocked] = useState(true);
  const [consoleSheetOpen, setConsoleSheetOpen] = useState(false);
  const [fullMixId, setFullMixId] = useState<string | null>(null);
  const [masterId, setMasterId] = useState<string | null>(null);
  const autoTimer = useRef<ReturnType<typeof setTimeout> | null>(null);
  const previews = usePreviews(songId);
  const player = useComparePlayer(previews.a, previews.b);
  const beat = useQuery({
    ...mixBeatQuery(serverMix.beat_id ?? ""),
    enabled: serverMix.beat_id !== null,
  });
  const fullMix = useQuery({ ...renderQuery(fullMixId ?? ""), enabled: fullMixId !== null });
  const master = useQuery({ ...renderQuery(masterId ?? ""), enabled: masterId !== null });
  const latestMixes = useQuery(latestMixQuery(songId));
  const nameOf = (takeId: string) => takes.get(takeId)?.name ?? "Deleted take";
  const lengthMs = Math.max(
    beat.data?.duration_ms ?? 0,
    ...serverMix.tracks.map(
      (track) =>
        (takes.get(track.take_id)?.duration_ms ?? 0) +
        Math.max(0, takes.get(track.take_id)?.offset_ms ?? 0),
    ),
    RANGE_MIN_MS,
  );

  function previewRequests(): [RenderRequest, RenderRequest] {
    const range = previewWindow(loopRange, playheadMs, lengthMs);
    const solo =
      tab === "enhance" ? (selected === null ? [] : [selected]) : previewSolo(serverMix, lanes.mix);
    const base = { kind: "mix" as const, range, solo };
    return [
      { ...base, variant: "bypass" },
      { ...base, variant: "processed" },
    ];
  }

  function preview(): void {
    const [before, after] = previewRequests();
    void previews.request(before, after);
  }

  const editor = useMixEditor(songId, () => {
    if (!autoPreview) return;
    if (autoTimer.current !== null) clearTimeout(autoTimer.current);
    autoTimer.current = setTimeout(preview, AUTO_PREVIEW_AFTER_SAVE_MS);
  });
  const mix = editor.shown(serverMix);

  // The full song before and after: the processed side is the mix the song keeps.
  function renderMix(): void {
    const full = { kind: "mix" as const, range: null, solo: [] };
    void previews
      .request({ ...full, variant: "bypass" }, { ...full, variant: "processed" })
      .then((pair) => {
        if (pair !== null) setFullMixId(pair.b);
      });
  }

  const render = useMutation({
    mutationFn: () =>
      requestRender(songId, {
        kind: "master",
        range: null,
        variant: "processed",
        solo: [],
        format: "wav24",
      }),
    onSuccess: (result) => {
      queryClient.setQueryData(mixKeys.render(result.id), result);
      setMasterId(result.id);
      // The rail's Release step reads the song's masters under this key.
      return queryClient.invalidateQueries({ queryKey: mixKeys.masters(songId) });
    },
    onError: (error) => {
      notifyError(toApiError(error));
    },
  });

  const replace = (next: Mix) => {
    queryClient.setQueryData(mixKeys.mix(songId), next);
  };
  const action = useMutation({
    mutationFn: async (run: () => Promise<Mix | undefined>) => run(),
    onSuccess: (next) => {
      if (next !== undefined) replace(next);
      return queryClient.invalidateQueries({ queryKey: mixKeys.mix(songId) });
    },
    onError: (error) => {
      notifyError(toApiError(error));
    },
  });
  const unused = unusedTakes(mix, takes.values());
  const addTake = (takeId: string) => {
    action.mutate(async () => {
      const next = await addTrack(songId, mix.revision, takeId);
      setSelected(next.tracks.find((track) => track.take_id === takeId)?.id ?? null);
      return next;
    });
  };
  const takeStarred = ({ take, track }: StarredOutside) => {
    if (track === null) addTake(take.id);
    else editor.editTrack(track.id, { take_id: take.id });
  };
  const feedback = useMutation({
    mutationFn: () => requestFeedback(songId),
    onSuccess: () => queryClient.invalidateQueries({ queryKey: mixKeys.mix(songId) }),
    onError: (error) => {
      notifyError(toApiError(error));
    },
  });

  // The console's faders play on the studio's transport while this page is open.
  const playingTakeIds = new Set(lanePlayback([...takes.values()]).map((take) => take.take_id));
  const trims = laneTrims(mix, playingTakeIds);
  const { beat: beatTrim, main: mainTrim, double: doubleTrim, adlib: adlibTrim } = trims;
  const { setLaneTrims } = session;
  useEffect(() => {
    const next: Partial<Record<LaneId, number>> = {};
    if (beatTrim !== undefined) next.beat = beatTrim;
    if (mainTrim !== undefined) next.main = mainTrim;
    if (doubleTrim !== undefined) next.double = doubleTrim;
    if (adlibTrim !== undefined) next.adlib = adlibTrim;
    setLaneTrims(next);
    return () => {
      setLaneTrims(null);
    };
  }, [beatTrim, mainTrim, doubleTrim, adlibTrim, setLaneTrims]);

  useStepAction(RENDER_MIX_ROW, renderMix);

  // One player at a time: the studio's transport starting pauses before and after.
  useEffect(() => {
    if (shellPlaying && player.playing) player.pause();
  }, [shellPlaying, player]);

  // A finished full mix moves the song's Mix step to done and the Next button on.
  const fullMixReady = fullMix.data?.status === "ready";
  useEffect(() => {
    if (!fullMixReady) return;
    void queryClient.invalidateQueries({ queryKey: [...queryKeyRoots.songs, "detail", songId] });
    void queryClient.invalidateQueries({ queryKey: mixKeys.latestMix(songId) });
  }, [fullMixReady, queryClient, songId]);

  const selectedIndex = mix.tracks.findIndex((track) => track.id === selected);
  const selectedTrack = mix.tracks[selectedIndex] ?? null;
  const moveSelection = (step: number) => {
    const next = mix.tracks[Math.max(0, Math.min(mix.tracks.length - 1, selectedIndex + step))];
    if (next !== undefined) setSelected(next.id);
  };
  const apply = (patch: ControlPatch) => {
    if (patch.scope === "track") editor.editTrack(patch.track_id, patch.patch);
    else editor.editMix(patch.patch);
  };
  const playPause = () => {
    if (player.playing) {
      player.pause();
      return;
    }
    transport.pause();
    void player.play();
  };

  useShortcut({ keys: "enter", scope: "Mix", description: "Render a preview", handler: preview });
  useShortcut({
    keys: "c",
    scope: "Mix",
    description: "Switch before and after",
    handler: player.toggle,
  });
  useShortcut({
    keys: "arrowup",
    scope: "Mix",
    description: "Previous track",
    handler: () => {
      moveSelection(-1);
    },
  });
  useShortcut({
    keys: "arrowdown",
    scope: "Mix",
    description: "Next track",
    handler: () => {
      moveSelection(1);
    },
  });
  useShortcut({
    keys: "m",
    scope: "Mix",
    description: "Mute the selected track's lane",
    enabled: selectedTrack !== null,
    handler: () => {
      if (selectedTrack !== null) lanes.toggleMute(selectedTrack.role);
    },
  });
  useShortcut({
    keys: "s",
    scope: "Mix",
    description: "Solo the selected track's lane",
    enabled: selectedTrack !== null,
    handler: () => {
      if (selectedTrack !== null) lanes.toggleSolo(selectedTrack.role);
    },
  });
  const fader = (step: number) => () => {
    if (selectedTrack === null) return;
    editor.editTrack(selectedTrack.id, {
      gain_trim_db: Math.min(12, Math.max(-60, selectedTrack.gain_trim_db + step)),
    });
  };
  const nudge = (step: number) => () => {
    if (selectedTrack === null) return;
    editor.editTrack(selectedTrack.id, {
      nudge_ms: Math.min(1000, Math.max(-1000, selectedTrack.nudge_ms + step)),
    });
  };
  const onTrack = selectedTrack !== null;
  useShortcut({
    keys: "shift+arrowup",
    scope: "Mix",
    description: "Fader up 0.5 dB",
    enabled: onTrack,
    handler: fader(FADER_STEP_DB),
  });
  useShortcut({
    keys: "shift+arrowdown",
    scope: "Mix",
    description: "Fader down 0.5 dB",
    enabled: onTrack,
    handler: fader(-FADER_STEP_DB),
  });
  useShortcut({
    keys: "alt+arrowleft",
    scope: "Mix",
    description: "Nudge earlier 5 ms",
    enabled: onTrack,
    handler: nudge(-NUDGE_STEP_MS),
  });
  useShortcut({
    keys: "alt+arrowright",
    scope: "Mix",
    description: "Nudge later 5 ms",
    enabled: onTrack,
    handler: nudge(NUDGE_STEP_MS),
  });
  useShortcut({
    keys: "e",
    scope: "Mix",
    description: "Export",
    handler: () => {
      setExportOpen(true);
    },
  });
  useShortcut({
    keys: "f",
    scope: "Mix",
    description: "Engineer notes",
    handler: () => {
      setFeedbackOpen(true);
    },
  });

  const pending = [
    ...previews.pending,
    ...[master.data].filter(
      (item): item is Render =>
        item !== undefined && (item.status === "queued" || item.status === "running"),
    ),
  ];
  const failed = previews.failed ?? (master.data?.status === "failed" ? master.data : null);
  const tracks = tab === "enhance" && selectedTrack !== null ? [selectedTrack] : mix.tracks;
  const rangeStart = (previews.b?.range?.start_ms ?? 0) / MS_PER_SECOND;
  const comparePair =
    fullMix.data?.status === "ready" && master.data?.status === "ready"
      ? { a: fullMix.data.id, b: master.data.id }
      : null;
  const lastMix =
    (fullMix.data?.status === "ready" ? fullMix.data : null) ??
    latestMixes.data?.items.find((item) => item.variant === "processed") ??
    null;
  const fullMixRendering =
    fullMix.data !== undefined &&
    (fullMix.data.status === "queued" || fullMix.data.status === "running");

  const openStage = (trackId: string, stage: string | null) => {
    setTab("enhance");
    setSelected(trackId);
    // The rack for this track renders on this click's commit; then its card comes into view.
    setTimeout(() => {
      const target = document.getElementById(
        stage === null ? EFFECTS_RACK_ID : stageAnchorId(stage),
      );
      target?.scrollIntoView({ block: "center", behavior: "smooth" });
      target?.focus({ preventScroll: true });
    }, 0);
    setConsoleSheetOpen(false);
  };
  const strips = consoleStrips(mix, session.open_split === null ? [] : STEM_NAMES, playingTakeIds);
  const consoleActions: ConsoleActions = {
    selectedTrackId: selected,
    nameOf,
    beat: mix.beat,
    onSelectTrack: setSelected,
    onOpenStage: openStage,
    onEditTrack: editor.editTrack,
    onEditMix: editor.editMix,
  };
  const masterSection = (
    <MasterSection loudness={mixLoudnessText(lastMix)}>
      <Button disabled={previews.requesting || fullMixRendering} onClick={renderMix}>
        Render mix
      </Button>
      <div aria-live="polite" className="grid gap-1 type-data text-ink-soft">
        {fullMix.data !== undefined && fullMixRendering && (
          <span>
            {renderStageText(fullMix.data)}{" "}
            {fullMix.data.status === "running" ? `${String(fullMix.data.progress)}%` : ""}
          </span>
        )}
        {fullMix.data?.status === "ready" && <span>Mix rendered. Before and after are ready.</span>}
        {fullMix.data?.status === "failed" && (
          <span role="alert" className="text-danger">
            {fullMix.data.error?.detail ?? "The mix didn't render."}
          </span>
        )}
      </div>
    </MasterSection>
  );

  return (
    <>
      <header className="flex flex-col gap-2">
        <p className="type-data text-ink-faint">
          {mixContextLine({
            tracks: mix.tracks.length,
            style: STYLE_LABELS[mix.style],
            lastMix,
          })}
        </p>
        <div className="flex flex-wrap items-end justify-between gap-3">
          <h1 id="mix-heading" lang="ur-Latn" className="type-display text-ink">
            {MIX_HEADING}
          </h1>
          <div className="flex flex-wrap items-center gap-2">
            <Select
              value={mix.style}
              onValueChange={(value) => {
                const style = MIX_STYLES.find((item) => item === value);
                if (style !== undefined) editor.editMix({ style });
              }}
            >
              <SelectTrigger aria-label="Song style" className="w-36">
                <SelectValue />
              </SelectTrigger>
              <SelectContent>
                {MIX_STYLES.map((style) => (
                  <SelectItem key={style} value={style}>
                    {STYLE_LABELS[style]}
                  </SelectItem>
                ))}
              </SelectContent>
            </Select>
            {(!wide || !consoleDocked) && (
              <Button
                variant="secondary"
                onClick={() => {
                  if (wide) setConsoleDocked(true);
                  else setConsoleSheetOpen(true);
                }}
              >
                <ChevronUp aria-hidden />
                Console
              </Button>
            )}
            <Button
              variant="secondary"
              onClick={() => {
                setFeedbackOpen(true);
              }}
            >
              <MessageSquare aria-hidden />
              Engineer notes
            </Button>
            <Button
              onClick={() => {
                setExportOpen(true);
              }}
            >
              <Download aria-hidden />
              Export
            </Button>
          </div>
        </div>
      </header>

      <StarredTakeNotices
        starred={starredOutside(mix, takes.values())}
        nameOf={nameOf}
        busy={action.isPending || editor.saving}
        onUse={takeStarred}
      />

      {wide && consoleDocked && (
        <DockedConsole
          strips={strips}
          actions={consoleActions}
          master={masterSection}
          onHide={() => {
            setConsoleDocked(false);
          }}
        />
      )}
      {!wide && (
        <ConsoleSheet
          open={consoleSheetOpen}
          onOpenChange={setConsoleSheetOpen}
          strips={strips}
          actions={consoleActions}
          master={masterSection}
        />
      )}

      <section aria-label="Playback" className="mt-4 grid gap-3 rounded-md border border-line p-3">
        <div className="flex flex-wrap items-center gap-3 rounded-sm bg-raised px-3 py-2">
          <Switch id="live-sound" checked={liveMode} onCheckedChange={setLiveMode} />
          <Label htmlFor="live-sound" className="type-heading">
            Live sound
          </Label>
          <span className="type-label text-ink-soft">
            {liveMode
              ? "Every knob change is heard instantly, processed in your browser."
              : "Off: you hear server renders, with before and after."}
          </span>
        </div>
        {liveMode ? (
          <LivePlayback
            songId={songId}
            mix={tab === "enhance" ? mix : monitoredMix(mix, lanes.mix)}
            solo={tab === "enhance" && selected !== null ? [selected] : []}
            master={tab === "mix"}
            loopRange={loopRange}
          />
        ) : (
          <>
            <div className="flex flex-wrap items-center gap-3">
              <Button disabled={!player.ready} onClick={playPause}>
                {player.playing ? <Pause aria-hidden /> : <Play aria-hidden />}
                {player.playing ? "Pause" : "Play"}
              </Button>
              <AbToggle
                value={player.side}
                onValueChange={player.choose}
                labels={{ a: "Before", b: "After" }}
                matchLoudness={{
                  checked: player.matchLoudness,
                  onCheckedChange: player.setMatchLoudness,
                }}
                offsetText={
                  player.ready
                    ? player.matchLoudness
                      ? levelMatchText(player.match, { a: "Before", b: "After" })
                      : "Unmatched: louder side may sound better"
                    : null
                }
              />
              <Button
                variant="ghost"
                aria-pressed={player.loop}
                onClick={() => {
                  player.setLoop(!player.loop);
                }}
              >
                <Repeat aria-hidden />
                Loop
              </Button>
              {previews.hearingPrevious && (
                <span className="type-data text-ink-soft">You're hearing the previous render</span>
              )}
            </div>
            <SpectrumView analyser={player.analyser} playing={player.playing} />
          </>
        )}
        <div className="grid gap-2">
          <Lane
            label="Beat"
            peaksId={beat.data?.files.peaks_id ?? null}
            position={rangeStart + player.position}
            onSeek={(seconds) => {
              setPlayheadMs(seconds * MS_PER_SECOND);
            }}
            selection={loopRange}
            onSelectionChange={setLoopRange}
          />
          {tracks.map((track) => (
            <Lane
              key={track.id}
              label={nameOf(track.take_id)}
              peaksId={takes.get(track.take_id)?.files.peaks_id ?? null}
              position={rangeStart + player.position}
              onSeek={(seconds) => {
                setPlayheadMs(seconds * MS_PER_SECOND);
              }}
            />
          ))}
        </div>
        <div className="flex flex-wrap items-center gap-3">
          <Button variant="secondary" disabled={previews.requesting} onClick={preview}>
            Preview
          </Button>
          <Button
            disabled={render.isPending}
            onClick={() => {
              render.mutate();
            }}
          >
            <Sparkles aria-hidden />
            Master
          </Button>
          {comparePair !== null && (
            <Button
              variant="ghost"
              onClick={() => {
                previews.show(comparePair);
              }}
            >
              Compare mix and master
            </Button>
          )}
          <div className="flex items-center gap-2">
            <Switch id="auto-preview" checked={autoPreview} onCheckedChange={setAutoPreview} />
            <Label htmlFor="auto-preview">Auto-preview</Label>
          </div>
          {editor.saving && <span className="type-data text-ink-faint">Saving…</span>}
        </div>
        <div aria-live="polite" className="grid gap-1 type-body text-ink-soft">
          {pending.map((item) => (
            <span key={item.id}>
              {pendingLabel(item)}: {renderStageText(item)}{" "}
              {item.status === "running" ? `${String(item.progress)}%` : ""}
            </span>
          ))}
          {failed !== null && (
            <span role="alert" className="text-danger">
              {failed.error?.detail ?? "The render failed."}{" "}
              <Button variant="link" onClick={preview}>
                Retry
              </Button>
            </span>
          )}
        </div>
      </section>

      <Tabs
        className="mt-4"
        value={tab}
        onValueChange={(value) => {
          setTab(value === "mix" ? "mix" : "enhance");
        }}
      >
        <TabsList>
          <TabsTrigger value="enhance">Enhance</TabsTrigger>
          <TabsTrigger value="mix">Mix</TabsTrigger>
        </TabsList>
        <TabsContent value={tab}>
          <div className="mt-3 flex gap-3 overflow-x-auto pb-3">
            {tab === "mix" && <BeatStrip mix={mix} onEdit={editor.editMix} />}
            {(tab === "enhance" ? tracks : mix.tracks).map((track) => (
              <TrackStrip
                key={track.id}
                track={track}
                name={nameOf(track.take_id)}
                presets={presets}
                swaps={unused.filter((take) => take.role === track.role)}
                selected={track.id === selected}
                onSelect={() => {
                  setSelected(track.id);
                }}
                onEdit={(patch) => {
                  editor.editTrack(track.id, patch);
                }}
                onRerunAuto={() => {
                  action.mutate(() => rerunAuto(songId, mix.revision, track.id));
                }}
                onRemove={() => {
                  action.mutate(async () => {
                    await removeTrack(songId, mix.revision, track.id);
                    return undefined;
                  });
                }}
              />
            ))}
            <AddTake
              takes={unused}
              noTracks={mix.tracks.length === 0}
              busy={action.isPending || editor.saving}
              onAdd={addTake}
            />
            {tab === "enhance" && mix.tracks.length > 1 && (
              <div className="grid content-start gap-2">
                <SlidersVertical aria-hidden className="text-ink-faint" />
                <span className="type-data text-ink-soft">
                  Pick a track with ↑ and ↓, or open Mix for all of them.
                </span>
              </div>
            )}
          </div>
          {tab === "enhance" && selectedTrack !== null && (
            <div className="grid gap-4">
              <EffectsRack
                track={selectedTrack}
                name={nameOf(selectedTrack.take_id)}
                presets={presets}
                live={liveMode}
                onEdit={(patch) => {
                  editor.editTrack(selectedTrack.id, patch);
                }}
              />
              <MyPresets
                track={selectedTrack}
                onApply={(userPresetId) => {
                  action.mutate(() =>
                    applyUserPreset(songId, mix.revision, selectedTrack.id, userPresetId),
                  );
                }}
              />
            </div>
          )}
          {tab === "mix" && (
            <MixEffects
              mix={mix}
              names={(track) => nameOf(track.take_id)}
              lastMaster={master.data ?? null}
              onEditMix={editor.editMix}
              onEditTrack={editor.editTrack}
            />
          )}
        </TabsContent>
      </Tabs>
      <FeedbackDrawer
        open={feedbackOpen}
        mix={mix}
        onClose={() => {
          setFeedbackOpen(false);
        }}
        onApply={apply}
        onRefresh={() => {
          feedback.mutate();
        }}
        refreshing={feedback.isPending}
      />
      <ExportDialog
        open={exportOpen}
        onOpenChange={setExportOpen}
        songId={songId}
        songTitle={songTitle}
        mix={mix}
        onRestore={(chosen) => {
          action.mutate(() => restoreMaster(songId, mix.revision, chosen.id));
          setExportOpen(false);
        }}
      />
    </>
  );
}

// The page keeps its heading while it loads, fails or waits for a mix.
function MixHeader({ context }: { readonly context: string }) {
  return (
    <header className="flex flex-col gap-2">
      <p className="type-data text-ink-faint">{context}</p>
      <h1 lang="ur-Latn" className="type-display text-ink">
        {MIX_HEADING}
      </h1>
    </header>
  );
}

function MixScreen() {
  const studio = useStudio();
  const songId = studio.song_id;
  const mix = useQuery(songMixQuery(songId));
  const presets = useQuery(presetsQuery());
  const takes = useQuery(songTakesQuery(songId));

  // Creating a mix needs neither the presets nor, over a beat, the takes: waiting for them would
  // leave the Next button's "Create the mix" with nothing to run.
  if (mix.data === null && (studio.song.beat !== null || takes.data !== undefined)) {
    const songTakes = takes.data?.items ?? [];
    return (
      <>
        <MixHeader context="No mix yet" />
        {studio.song.beat === null && songTakes.length === 0 ? (
          <NothingToMix songId={songId} />
        ) : (
          <NoMixYet songId={songId} takesSettling={songTakes.some(takeSettling)} />
        )}
      </>
    );
  }
  if (mix.isError || presets.isError || takes.isError) {
    const error = mix.error ?? presets.error ?? takes.error;
    return (
      <>
        <MixHeader context="Mix" />
        <ErrorState
          title="Couldn't load the mixer"
          detail={messageForError(toApiError(error))}
          onRetry={() => {
            void mix.refetch();
            void presets.refetch();
            void takes.refetch();
          }}
        />
      </>
    );
  }
  if (mix.isPending || mix.data === null || presets.isPending || takes.isPending) {
    return (
      <>
        <MixHeader context="Mix" />
        <LoadingBlock label="Loading the mixer" />
      </>
    );
  }
  const byId = new Map(takes.data.items.map((take) => [take.id, take]));
  return (
    <Mixer
      mix={mix.data}
      presets={presets.data}
      takes={byId}
      songId={songId}
      songTitle={studio.song.title}
    />
  );
}

export function MixTabPage() {
  const studio = useStudio();
  return (
    <div className="mx-auto flex w-full max-w-6xl flex-col px-2 py-4 md:px-8 md:py-8">
      <PageTitle parts={["Mix", studio.song.title]} />
      <article
        aria-label="Mix"
        className="grid grid-cols-1 gap-2 rounded-md border border-line bg-surface px-3 py-6 shadow-sm md:px-8 md:py-8"
      >
        <MixScreen />
      </article>
    </div>
  );
}
