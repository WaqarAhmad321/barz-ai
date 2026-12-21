import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import {
  AudioWaveform,
  Layers,
  MessageCircle,
  Mic,
  Music,
  Star,
  X,
  type LucideIcon,
} from "lucide-react";
import {
  useEffect,
  useRef,
  useState,
  type KeyboardEvent,
  type PointerEvent,
  type ReactNode,
} from "react";
import { Link } from "react-router";
import type { Draft, TakeRole } from "@barz/shared";
import { lanePlayback } from "@/shared/studio/lane-playback";
import { sectionTitle } from "@/shared/studio/section-title";
import { formatDuration } from "@/shared/audio/musical-time";
import { resamplePeaks } from "@/shared/audio/peaks";
import { PeaksCanvas } from "@/shared/audio/peaks-canvas";
import { drawBars, themeColor, useThemeVersion } from "@/shared/audio/peaks-drawing";
import { barCount } from "@/shared/audio/waveform-geometry";
import { Playhead } from "@/shared/audio/playhead";
import { TimelineRuler } from "@/shared/audio/timeline-ruler";
import { useTransport, useTransportState } from "@/shared/audio/transport-context";
import { usePeaks } from "@/shared/audio/use-peaks";
import { useMediaQuery } from "@/shared/lib/use-media-query";
import { useBarClock } from "@/shared/studio/bar-clock-context";
import { useConsoleSlot } from "@/shared/studio/console-slot";
import { barSeconds, sectionBlocks } from "@/shared/studio/draft-bars";
import { cn } from "@/shared/lib/utils";
import { laneAudible, useLaneMix, type LaneId } from "@/shared/studio/lane-mix";
import { liveTakeSeconds, type LiveTake } from "@/shared/studio/live-take";
import { useStudio } from "@/shared/studio/studio-context";
import { splitLayout, type StemClip } from "@/shared/studio/split-layout";
import { STEM_LANE_LOOKS } from "@/shared/studio/stem-lanes";
import { useLiveTake, useStudioSession } from "@/shared/studio/studio-session";
import { studioPath } from "@/shared/studio/studio-steps";
import { notifyError } from "@/shared/ui/notify";
import { Button } from "@/shared/ui/button";
import { Sheet, SheetContent, SheetTitle } from "@/shared/ui/sheet";
import { ToggleGroup, ToggleGroupItem } from "@/shared/ui/toggle-group";
import { setBestTake, songTakesQuery, studioKeys } from "../api/studio-api";
import {
  DOCK_STEP_PX,
  MIN_DOCK_PX,
  clampDockHeight,
  pixelsPerSecond,
  takeLanes,
  timelineSeconds,
  type TakeClip,
} from "../lib/timeline-layout";
import { useStudioBeat } from "../api/use-studio-beat";
import { useTimeline } from "../shell/timeline-context";

const WIDE_QUERY = "(min-width: 900px)";
const PIXELS_PER_BAR = { wide: 30, phone: 24 } as const;
const LANE_ROLES: readonly { role: TakeRole; label: string; icon: typeof Mic }[] = [
  { role: "main", label: "Main", icon: Mic },
  { role: "double", label: "Doubles", icon: Layers },
  { role: "adlib", label: "Ad-libs", icon: MessageCircle },
];
const MS_PER_SECOND = 1000;

function MixToggle({
  pressed,
  label,
  letter,
  onPress,
}: {
  pressed: boolean;
  label: string;
  letter: string;
  onPress: () => void;
}) {
  return (
    <button
      type="button"
      aria-label={label}
      aria-pressed={pressed}
      title={label}
      onClick={onPress}
      className={cn(
        // On touch the 24px box keeps the 50px lane, and a 44px pseudo-element takes the tap.
        "relative flex size-6 items-center justify-center rounded-xs border type-data text-[11px] font-semibold pointer-coarse:after:absolute pointer-coarse:after:-inset-2.5 pointer-coarse:after:content-['']",
        pressed ? "border-ink bg-ink text-page" : "border-line text-ink-soft hover:bg-raised",
      )}
    >
      {letter}
    </button>
  );
}

function LaneHeader({
  icon: Icon,
  label,
  note,
  lane,
}: {
  icon: LucideIcon;
  label: string;
  note: string;
  lane: LaneId;
}) {
  const { mix, toggleMute, toggleSolo } = useLaneMix();
  return (
    <div className="sticky left-0 z-10 flex h-[50px] w-24 shrink-0 flex-col justify-center gap-1 border-r border-b border-line bg-surface px-2 min-[900px]:w-[164px] min-[900px]:flex-row min-[900px]:items-center min-[900px]:justify-start min-[900px]:px-3">
      <div className="flex min-w-0 flex-col justify-center gap-0.5 min-[900px]:flex-1">
        <span className="flex items-center gap-1.5 truncate type-label font-semibold text-ink">
          <Icon className="size-3.5 shrink-0" aria-hidden />
          {label}
        </span>
        <span className="hidden truncate type-data text-[11px] text-ink-faint min-[900px]:block">
          {note}
        </span>
      </div>
      <div className="flex shrink-0 gap-1 pointer-coarse:gap-5">
        <MixToggle
          letter="M"
          label={`Mute ${label}`}
          pressed={mix.muted.includes(lane)}
          onPress={() => {
            toggleMute(lane);
          }}
        />
        <MixToggle
          letter="S"
          label={`Solo ${label}`}
          pressed={mix.soloed.includes(lane)}
          onPress={() => {
            toggleSolo(lane);
          }}
        />
      </div>
    </div>
  );
}

function Clip({
  clip,
  pps,
  playing,
  songId,
  onStar,
}: {
  clip: TakeClip;
  pps: number;
  playing: boolean;
  songId: string;
  onStar: (clip: TakeClip) => void;
}) {
  const peaks = usePeaks(clip.peaks_id);
  const width = Math.max(4, Math.round(clip.duration_seconds * pps));
  return (
    <div
      className={cn(
        "absolute top-1 bottom-1 overflow-hidden rounded-xs border bg-raised",
        playing ? "border-ink-faint" : "border-line opacity-55",
      )}
      style={{ left: clip.start_seconds * pps, width }}
      data-testid="take-clip"
      data-playing={playing}
    >
      <Link
        to={`${studioPath(songId, "record")}/takes/${clip.id}`}
        className="absolute inset-0 z-10 rounded-xs focus-visible:outline-offset-0"
        title={playing ? `${clip.name}: plays on this lane` : `${clip.name}: star it to play it`}
      >
        <span className="absolute top-0.5 left-6 type-data text-[11px] text-ink-soft">
          {clip.name}
        </span>
      </Link>
      <button
        type="button"
        aria-label={clip.is_best ? `Unstar ${clip.name}` : `Star ${clip.name}`}
        aria-pressed={clip.is_best}
        className="absolute top-0 left-0 z-20 flex size-5 items-center justify-center text-ink-soft hover:text-ink"
        onClick={() => {
          onStar(clip);
        }}
      >
        <Star className={cn("size-3", clip.is_best && "fill-current text-ink")} aria-hidden />
      </button>
      {peaks.kind === "ready" && (
        <PeaksCanvas peaks={peaks.peaks} widthPx={width} className="pt-3" />
      )}
    </div>
  );
}

function StemLaneClip({ clip, pps }: { clip: StemClip; pps: number }) {
  const peaks = usePeaks(clip.peaks_id);
  const width = Math.max(4, Math.round(clip.duration_seconds * pps));
  return (
    <div
      className="absolute top-1 bottom-1 overflow-hidden rounded-xs border border-ink-faint bg-raised"
      style={{ left: clip.start_seconds * pps, width }}
      data-testid="stem-clip"
    >
      {peaks.kind === "ready" && <PeaksCanvas peaks={peaks.peaks} widthPx={width} />}
    </div>
  );
}

// The take being recorded, growing in `rec` on its lane until it is kept or discarded.
function LiveClip({ take, pps }: { take: LiveTake; pps: number }) {
  const canvas = useRef<HTMLCanvasElement>(null);
  const themeVersion = useThemeVersion();
  const width = Math.max(4, Math.round(liveTakeSeconds(take) * pps));
  useEffect(() => {
    const element = canvas.current;
    if (element !== null) {
      drawBars(element, resamplePeaks(take.peaks, barCount(width)), themeColor(element, "--rec"));
    }
  }, [take, width, themeVersion]);
  return (
    <div
      className="absolute top-1 bottom-1 overflow-hidden rounded-xs border-2 border-rec bg-surface"
      style={{ left: take.start_seconds * pps, width }}
      data-testid="live-take"
      data-state={take.state}
    >
      <span className="absolute top-0.5 left-1.5 z-10 type-data text-[11px] font-semibold text-rec">
        {take.state === "recording" ? "REC" : "New take"}
      </span>
      <canvas ref={canvas} aria-hidden style={{ width }} className="block h-full pt-3" />
    </div>
  );
}

function blockTitle(draft: Draft, index: number): string {
  const section = draft.sections[index];
  return section === undefined ? "" : sectionTitle(draft, section);
}

function Lane({ children, width, lane }: { children: ReactNode; width: number; lane: LaneId }) {
  const { mix } = useLaneMix();
  const audible = laneAudible(mix, lane);
  return (
    <div
      className={cn("relative h-[50px] border-b border-line", !audible && "opacity-45")}
      style={{ minWidth: width }}
      data-testid={`lane-${lane}`}
      data-audible={audible}
    >
      {children}
    </div>
  );
}

// Ruler, sections, the beat and the takes on one scale, with the shared playhead across them.
function TimelineView({ wide }: { wide: boolean }) {
  const studio = useStudio();
  const transport = useTransport();
  const { link, beat } = useStudioBeat();
  const takes = useQuery(songTakesQuery(studio.song_id));
  const { loop } = useTransportState();
  const liveTake = useLiveTake();
  const { open_split: openSplit } = useStudioSession();
  const queryClient = useQueryClient();
  const [pickedLane, setPickedLane] = useState<LaneId | null>(null);
  const star = useMutation({
    mutationFn: (clip: TakeClip) => setBestTake(clip.id, !clip.is_best),
    onSuccess: () =>
      queryClient.invalidateQueries({ queryKey: studioKeys.songTakeLists(studio.song_id) }),
    onError: () => {
      notifyError("Couldn't star that take. Try again.");
    },
  });
  const beatPeaks = usePeaks(beat?.files.peaks_id ?? null);
  const bpm = link?.bpm ?? null;
  const clock = useBarClock();
  const pps = pixelsPerSecond(bpm, wide ? PIXELS_PER_BAR.wide : PIXELS_PER_BAR.phone);
  const blocks = sectionBlocks(studio.draft);
  const sectionBars = blocks.reduce((sum, block) => sum + block.bars, 0);
  const lanes = takeLanes(takes.data?.items ?? []);
  const split =
    openSplit === null ? null : splitLayout(openSplit, studio.song_id, takes.data?.items ?? []);
  const stemClips = split?.stems ?? [];
  const playingIds = new Set(lanePlayback(takes.data?.items ?? []).map((take) => take.take_id));
  const laneChoices: readonly { lane: LaneId; label: string }[] = [
    { lane: "beat", label: "Beat" },
    ...LANE_ROLES.map(({ role, label }) => ({ lane: role, label })),
    ...stemClips.map((clip) => ({ lane: clip.lane, label: STEM_LANE_LOOKS[clip.name].label })),
  ];
  const firstTakeLane = LANE_ROLES.find(({ role }) => lanes[role].length > 0)?.role ?? "beat";
  const phoneLane = laneChoices.some((choice) => choice.lane === pickedLane)
    ? (pickedLane ?? firstTakeLane)
    : firstTakeLane;
  // A phone shows one lane at a time, picked above the lanes.
  const shows = (lane: LaneId) => wide || lane === phoneLane;
  const beatSeconds = (beat?.duration_ms ?? 0) / MS_PER_SECOND;
  const seconds = timelineSeconds({
    beat_seconds: beatSeconds,
    section_bars: sectionBars,
    clock,
    clips: [...Object.values(lanes).flat(), ...stemClips],
  });
  const liveEnd = liveTake === null ? 0 : liveTake.start_seconds + liveTakeSeconds(liveTake);
  const width = Math.max(320, Math.ceil(Math.max(seconds, liveEnd) * pps) + 40);

  const seekAt = (event: PointerEvent<HTMLDivElement>) => {
    const bounds = event.currentTarget.getBoundingClientRect();
    transport.seek(Math.max(0, (event.clientX - bounds.left) / pps));
  };

  if (link === null && split === null) {
    return (
      <div className="flex flex-1 flex-col items-start gap-3 p-4">
        <p className="type-body text-ink-soft">Pick a beat to see the song on a timeline.</p>
        <Button
          variant="secondary"
          size="dense"
          onClick={() => {
            studio.openBeatPicker();
          }}
        >
          <Music aria-hidden />
          Pick a beat
        </Button>
      </div>
    );
  }

  const sectionPx = clock === null ? null : barSeconds(clock.bpm) * pps;
  const originPx = (clock?.origin_seconds ?? 0) * pps;
  return (
    <>
      {!wide && (
        <ToggleGroup
          type="single"
          aria-label="Lane"
          value={phoneLane}
          onValueChange={(value) => {
            const choice = laneChoices.find((item) => item.lane === value);
            if (choice !== undefined) setPickedLane(choice.lane);
          }}
          className="flex shrink-0 flex-wrap gap-1 border-b border-line px-3 py-2"
        >
          {laneChoices.map((choice) => (
            <ToggleGroupItem
              key={choice.lane}
              value={choice.lane}
              className="h-11 rounded-full px-3"
            >
              {choice.label}
            </ToggleGroupItem>
          ))}
        </ToggleGroup>
      )}
      <div className="relative min-h-0 flex-1 overflow-auto" data-testid="timeline-lanes">
        <div className="relative flex min-w-full" style={{ width: width + 164 }}>
          <div className="sticky left-0 z-20 flex w-24 shrink-0 flex-col bg-surface min-[900px]:w-[164px]">
            <div className="flex h-6 items-center border-r border-b border-line px-3 type-data text-[11px] text-ink-faint">
              {bpm === null ? "Time" : "Bar"}
            </div>
            <div className="flex h-7 items-center border-r border-b border-line px-3 type-data text-[11px] text-ink-faint">
              Song
            </div>
            {shows("beat") && (
              <LaneHeader
                icon={AudioWaveform}
                label="Beat"
                note={link?.title ?? "No beat yet"}
                lane="beat"
              />
            )}
            {LANE_ROLES.filter(({ role }) => shows(role)).map(({ role, label, icon }) => (
              <LaneHeader
                key={role}
                icon={icon}
                label={label}
                lane={role}
                note={
                  lanes[role].length === 0
                    ? "No takes"
                    : `${String(lanes[role].length)} take${lanes[role].length === 1 ? "" : "s"}`
                }
              />
            ))}
            {stemClips
              .filter((clip) => shows(clip.lane))
              .map((clip) => (
                <LaneHeader
                  key={clip.lane}
                  icon={STEM_LANE_LOOKS[clip.name].icon}
                  label={STEM_LANE_LOOKS[clip.name].label}
                  lane={clip.lane}
                  note={split?.title ?? ""}
                />
              ))}
          </div>
          <div className="relative flex-1">
            <div
              className="cursor-pointer"
              onPointerDown={seekAt}
              role="presentation"
              title="Move the playhead"
            >
              <TimelineRuler
                startSeconds={0}
                widthPx={width}
                pixelsPerSecond={pps}
                bpm={clock?.bpm ?? null}
                originSeconds={clock?.origin_seconds ?? 0}
              />
            </div>
            {loop !== null && (
              <div
                className="pointer-events-none absolute inset-y-0 z-0 border-x border-ink-faint bg-ink/5"
                style={{ left: loop.start * pps, width: (loop.end - loop.start) * pps }}
                data-testid="loop-region"
                aria-hidden
              />
            )}
            <div className="relative h-7 border-b border-line" style={{ minWidth: width }}>
              {sectionPx !== null &&
                blocks.map((block) => (
                  <div
                    key={block.id}
                    className={cn(
                      "absolute top-1 bottom-1 flex items-center gap-1.5 overflow-hidden rounded-xs border px-1.5 type-data text-[11px] whitespace-nowrap",
                      block.written
                        ? "border-line bg-raised text-ink"
                        : "border-dashed border-control text-ink-faint",
                    )}
                    style={{
                      left: originPx + block.start_bar * sectionPx,
                      width: block.bars * sectionPx - 2,
                    }}
                  >
                    <b className="font-semibold">{blockTitle(studio.draft, block.section_index)}</b>
                    <span className="text-ink-faint">
                      {block.written ? String(block.bars) : "not written"}
                    </span>
                  </div>
                ))}
            </div>
            {shows("beat") && (
              <Lane width={width} lane="beat">
                {beatPeaks.kind === "ready" && (
                  <div className="absolute top-1 bottom-1 left-0 overflow-hidden rounded-xs bg-raised">
                    <PeaksCanvas
                      peaks={beatPeaks.peaks}
                      widthPx={Math.max(4, Math.round(beatSeconds * pps))}
                    />
                  </div>
                )}
                {link !== null && beatPeaks.kind !== "ready" && (
                  <span className="absolute inset-y-0 left-2 flex items-center type-label text-ink-faint">
                    {beatPeaks.kind === "error"
                      ? "Couldn't load the beat's waveform"
                      : "Loading the beat"}
                  </span>
                )}
              </Lane>
            )}
            {LANE_ROLES.filter(({ role }) => shows(role)).map(({ role }) => (
              <Lane key={role} width={width} lane={role}>
                {lanes[role].map((clip) => (
                  <Clip
                    key={clip.id}
                    clip={clip}
                    pps={pps}
                    playing={playingIds.has(clip.id)}
                    songId={studio.song_id}
                    onStar={(target) => {
                      star.mutate(target);
                    }}
                  />
                ))}
                {liveTake !== null && liveTake.role === role && (
                  <LiveClip take={liveTake} pps={pps} />
                )}
              </Lane>
            ))}
            {stemClips
              .filter((clip) => shows(clip.lane))
              .map((clip) => (
                <Lane key={clip.lane} width={width} lane={clip.lane}>
                  <StemLaneClip clip={clip} pps={pps} />
                </Lane>
              ))}
            <Playhead pixelsPerSecond={pps} />
          </div>
        </div>
        <p className="sr-only">
          {formatDuration(seconds)} long, {String(sectionBars)} bars of lyrics
        </p>
      </div>
    </>
  );
}

// The phone sheet's title is the dialog's own heading, so the sheet names itself once.
function DockHeader({ heading, onClose }: { heading: ReactNode; onClose: () => void }) {
  const studio = useStudio();
  const { link } = useStudioBeat();
  const bpm = link?.bpm ?? null;
  const bars = sectionBlocks(studio.draft).reduce((sum, block) => sum + block.bars, 0);
  return (
    <div className="flex h-11 shrink-0 items-center gap-3 border-b border-line px-4">
      {heading}
      <span className="type-data text-ink-faint">
        {String(bars)} bars
        {bpm === null ? "" : ` · ${String(Math.round(bpm))} BPM`} · 4/4
      </span>
      <span className="flex-1" />
      <Button variant="ghost" size="icon-dense" aria-label="Close the timeline" onClick={onClose}>
        <X />
      </Button>
    </div>
  );
}

function ResizeHandle() {
  const timeline = useTimeline();
  const drag = useRef<{ startY: number; startHeight: number } | null>(null);
  const resizeTo = (height: number) => {
    timeline.setHeight(clampDockHeight(height, window.innerHeight));
  };
  return (
    <button
      type="button"
      aria-label="Resize the timeline"
      title="Drag, or use the up and down arrow keys"
      className="group absolute inset-x-0 -top-1.5 z-30 flex h-3 cursor-row-resize touch-none items-center justify-center focus-visible:outline-offset-0"
      onPointerDown={(event) => {
        event.currentTarget.setPointerCapture(event.pointerId);
        drag.current = { startY: event.clientY, startHeight: timeline.heightPx };
      }}
      onPointerMove={(event) => {
        if (drag.current !== null) {
          resizeTo(drag.current.startHeight + drag.current.startY - event.clientY);
        }
      }}
      onPointerUp={() => {
        drag.current = null;
      }}
      onKeyDown={(event: KeyboardEvent<HTMLButtonElement>) => {
        if (event.key === "ArrowUp" || event.key === "ArrowDown") {
          event.preventDefault();
          resizeTo(timeline.heightPx + (event.key === "ArrowUp" ? DOCK_STEP_PX : -DOCK_STEP_PX));
        }
      }}
    >
      <span className="h-1 w-9 rounded-full bg-line group-hover:bg-control" aria-hidden />
    </button>
  );
}

// app-ui.md → Studio v2 → Timeline dock: a resizable dock on desktop, a bottom sheet on a phone.
export function TimelineDock() {
  const timeline = useTimeline();
  const consoleSlot = useConsoleSlot();
  const wide = useMediaQuery(WIDE_QUERY);
  const close = () => {
    timeline.setOpen(false);
  };
  if (!wide) {
    return (
      <Sheet
        open={timeline.open}
        onOpenChange={(open) => {
          timeline.setOpen(open);
        }}
      >
        <SheetContent
          side="bottom"
          showCloseButton={false}
          className="h-[min(58svh,470px)] gap-0 p-0"
          aria-describedby={undefined}
        >
          <DockHeader
            heading={<SheetTitle className="type-heading">Timeline</SheetTitle>}
            onClose={close}
          />
          <TimelineView wide={false} />
        </SheetContent>
      </Sheet>
    );
  }
  if (!timeline.open) {
    return null;
  }
  return (
    <section
      aria-label="Timeline"
      className="relative flex shrink-0 flex-col border-t border-line bg-surface"
      style={{
        height: consoleSlot.shown
          ? MIN_DOCK_PX
          : clampDockHeight(timeline.heightPx, window.innerHeight),
      }}
    >
      <ResizeHandle />
      <DockHeader heading={<h2 className="type-heading">Timeline</h2>} onClose={close} />
      <TimelineView wide />
    </section>
  );
}
