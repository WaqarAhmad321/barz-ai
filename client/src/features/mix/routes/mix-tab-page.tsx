import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { Download, MessageSquare, Pause, Play, Repeat, Sparkles } from "lucide-react";
import { useRef, useState } from "react";
import { Link } from "react-router";
import {
  MIX_STYLES,
  type ControlPatch,
  type Mix,
  type MixPresets,
  type Render,
  type RenderRequest,
  type Take,
} from "@barz/shared";
import { PageTitle } from "@/shared/a11y/page-title";
import { toApiError } from "@/shared/api/api-error";
import { messageForError } from "@/shared/api/error-message";
import { PeaksWaveform, type TimeRange } from "@/shared/audio/peaks-waveform";
import { usePeaks } from "@/shared/audio/use-peaks";
import { useShortcut } from "@/shared/shortcuts/shortcuts-context";
import { useStudio } from "@/shared/studio/studio-context";
import { AbToggle } from "@/shared/ui/ab-toggle";
import { Button } from "@/shared/ui/button";
import { EmptyState } from "@/shared/ui/empty-state";
import { ErrorState } from "@/shared/ui/error-state";
import { LoadingBlock } from "@/shared/ui/loading-block";
import { notifyError } from "@/shared/ui/notify";
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "@/shared/ui/select";
import { Switch } from "@/shared/ui/switch";
import { Tabs, TabsList, TabsTrigger } from "@/shared/ui/tabs";
import { Label } from "@/shared/ui/label";
import { SlidersVertical } from "lucide-react";
import {
  applyUserPreset,
  createMix,
  mixBeatQuery,
  mixKeys,
  mixQuery,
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
import { FeedbackDrawer } from "../components/drawers";
import { EffectsRack } from "../components/effects-rack";
import { ExportDialog } from "../components/export-dialog";
import { MixEffects } from "../components/mix-effects";
import { TrackStrip } from "../components/track-strip";
import { levelMatchText } from "../lib/level-match";
import { renderStageText } from "../lib/render-status";

const MS_PER_SECOND = 1000;
const PREVIEW_MS = 20_000;
const RANGE_MIN_MS = 5_000;
const RANGE_MAX_MS = 60_000;
const AUTO_PREVIEW_AFTER_SAVE_MS = 400;
const FADER_STEP_DB = 0.5;
const NUDGE_STEP_MS = 5;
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
  const [tab, setTab] = useState<Tab>("enhance");
  const [selected, setSelected] = useState<string | null>(serverMix.tracks[0]?.id ?? null);
  const [soloed, setSoloed] = useState<readonly string[]>([]);
  const [loopRange, setLoopRange] = useState<TimeRange | null>(null);
  const [playheadMs, setPlayheadMs] = useState(0);
  const [autoPreview, setAutoPreview] = useState(true);
  const [liveMode, setLiveMode] = useState(false);
  const [feedbackOpen, setFeedbackOpen] = useState(false);
  const [exportOpen, setExportOpen] = useState(false);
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
    const solo = tab === "enhance" ? (selected === null ? [] : [selected]) : [...soloed];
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

  const render = useMutation({
    mutationFn: (kind: "mix" | "master") =>
      requestRender(
        songId,
        kind === "mix"
          ? { kind: "mix", range: null, variant: "processed", solo: [] }
          : { kind: "master", range: null, variant: "processed", solo: [], format: "wav24" },
      ),
    onSuccess: (result) => {
      queryClient.setQueryData(mixKeys.render(result.id), result);
      if (result.kind === "mix") setFullMixId(result.id);
      else setMasterId(result.id);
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
  const feedback = useMutation({
    mutationFn: () => requestFeedback(songId),
    onSuccess: () => queryClient.invalidateQueries({ queryKey: mixKeys.mix(songId) }),
    onError: (error) => {
      notifyError(toApiError(error));
    },
  });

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
    if (player.playing) player.pause();
    else void player.play();
  };

  useShortcut({
    keys: "space",
    scope: "Mix",
    description: "Play or pause",
    enabled: !liveMode,
    handler: playPause,
  });
  useShortcut({ keys: "enter", scope: "Mix", description: "Render a preview", handler: preview });
  useShortcut({
    keys: "c",
    scope: "Mix",
    description: "Switch before and after",
    handler: player.toggle,
  });
  useShortcut({
    keys: "l",
    scope: "Mix",
    description: "Loop on or off",
    handler: () => {
      player.setLoop(!player.loop);
    },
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
    description: "Mute the selected track",
    enabled: selectedTrack !== null,
    handler: () => {
      if (selectedTrack !== null) editor.editTrack(selectedTrack.id, { mute: !selectedTrack.mute });
    },
  });
  useShortcut({
    keys: "s",
    scope: "Mix",
    description: "Solo the selected track",
    enabled: selectedTrack !== null,
    handler: () => {
      if (selectedTrack === null) return;
      setSoloed((current) =>
        current.includes(selectedTrack.id)
          ? current.filter((id) => id !== selectedTrack.id)
          : [...current, selectedTrack.id],
      );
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
    ...[fullMix.data, master.data].filter(
      (item): item is Render =>
        item !== undefined && (item.status === "queued" || item.status === "running"),
    ),
  ];
  const failed =
    previews.failed ??
    [fullMix.data, master.data].find((item) => item?.status === "failed") ??
    null;
  const tracks = tab === "enhance" && selectedTrack !== null ? [selectedTrack] : mix.tracks;
  const heard = tab === "enhance" ? (selected === null ? [] : [selected]) : [...soloed];
  const rangeStart = (previews.b?.range?.start_ms ?? 0) / MS_PER_SECOND;
  const comparePair =
    fullMix.data?.status === "ready" && master.data?.status === "ready"
      ? { a: fullMix.data.id, b: master.data.id }
      : null;

  return (
    <>
      <div className="flex flex-wrap items-center justify-between gap-3">
        <h1 className="type-display">Mix</h1>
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
            mix={mix}
            solo={heard}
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
            variant="secondary"
            disabled={render.isPending}
            onClick={() => {
              render.mutate("mix");
            }}
          >
            Full mix
          </Button>
          <Button
            disabled={render.isPending}
            onClick={() => {
              render.mutate("master");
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
              {item.kind === "master" ? "Master" : item.range === null ? "Full mix" : "Preview"}:{" "}
              {renderStageText(item)} {item.status === "running" ? `${String(item.progress)}%` : ""}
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
      </Tabs>
      <div className="mt-3 flex gap-3 overflow-x-auto pb-3">
        {tab === "mix" && <BeatStrip mix={mix} onEdit={editor.editMix} />}
        {(tab === "enhance" ? tracks : mix.tracks).map((track) => (
          <TrackStrip
            key={track.id}
            track={track}
            name={nameOf(track.take_id)}
            presets={presets}
            selected={track.id === selected}
            soloed={soloed.includes(track.id)}
            onSelect={() => {
              setSelected(track.id);
            }}
            onSolo={() => {
              setSoloed((current) =>
                current.includes(track.id)
                  ? current.filter((id) => id !== track.id)
                  : [...current, track.id],
              );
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

function MixScreen() {
  const studio = useStudio();
  const songId = studio.song_id;
  const queryClient = useQueryClient();
  const mix = useQuery(mixQuery(songId));
  const presets = useQuery(presetsQuery());
  const takes = useQuery(songTakesQuery(songId));
  const create = useMutation({
    mutationFn: () => createMix(songId),
    onSuccess: (created) => {
      queryClient.setQueryData(mixKeys.mix(songId), created);
    },
    onError: (error) => {
      notifyError(toApiError(error));
    },
  });

  if (mix.isPending || presets.isPending || takes.isPending) {
    return <LoadingBlock label="Loading the mixer" />;
  }
  if (mix.isError || presets.isError || takes.isError) {
    const error = mix.error ?? presets.error ?? takes.error;
    return (
      <ErrorState
        title="Couldn't load the mixer"
        detail={messageForError(toApiError(error))}
        onRetry={() => {
          void mix.refetch();
          void presets.refetch();
          void takes.refetch();
        }}
      />
    );
  }
  const byId = new Map(takes.data.items.map((take) => [take.id, take]));
  if (mix.data === null) {
    const nothing = studio.song.beat === null && takes.data.items.length === 0;
    return (
      <EmptyState
        icon={SlidersVertical}
        title={nothing ? "Record a take first" : "Mix this song"}
        description={
          nothing
            ? "A mix needs a beat or a take. Record one, then come back."
            : "The mixer starts with the newest take of each role and sets everything automatically."
        }
        action={
          nothing ? (
            <Button asChild>
              <Link to={`/songs/${songId}/record`}>Go to Record</Link>
            </Button>
          ) : (
            <Button
              disabled={create.isPending}
              onClick={() => {
                create.mutate();
              }}
            >
              Mix this song
            </Button>
          )
        }
      />
    );
  }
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
    <main className="mx-auto grid w-full max-w-6xl gap-2 px-4 py-6">
      <PageTitle parts={["Mix", studio.song.title]} />
      <MixScreen />
    </main>
  );
}
