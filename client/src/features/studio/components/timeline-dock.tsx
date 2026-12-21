import { useQuery } from "@tanstack/react-query";
import { AudioWaveform, Layers, MessageCircle, Mic, Music, X } from "lucide-react";
import { useRef, type KeyboardEvent, type PointerEvent, type ReactNode } from "react";
import type { Draft, TakeRole } from "@barz/shared";
import { sectionTitle } from "@/shared/studio/section-title";
import { formatDuration } from "@/shared/audio/musical-time";
import { PeaksCanvas } from "@/shared/audio/peaks-canvas";
import { Playhead } from "@/shared/audio/playhead";
import { TimelineRuler } from "@/shared/audio/timeline-ruler";
import { useTransport } from "@/shared/audio/transport-context";
import { usePeaks } from "@/shared/audio/use-peaks";
import { useMediaQuery } from "@/shared/lib/use-media-query";
import { barSeconds, sectionBlocks } from "@/shared/studio/draft-bars";
import { cn } from "@/shared/lib/utils";
import { useStudio } from "@/shared/studio/studio-context";
import { Button } from "@/shared/ui/button";
import { Sheet, SheetContent, SheetTitle } from "@/shared/ui/sheet";
import { songTakesQuery } from "../api/studio-api";
import {
  DOCK_STEP_PX,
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

function LaneHeader({
  icon: Icon,
  label,
  note,
}: {
  icon: typeof Mic;
  label: string;
  note: string;
}) {
  return (
    <div className="sticky left-0 z-10 flex h-[50px] w-24 shrink-0 flex-col justify-center gap-0.5 border-r border-b border-line bg-surface px-3 min-[900px]:w-[164px]">
      <span className="flex items-center gap-1.5 type-label font-semibold text-ink">
        <Icon className="size-3.5 shrink-0" aria-hidden />
        {label}
      </span>
      <span className="truncate type-data text-[11px] text-ink-faint">{note}</span>
    </div>
  );
}

function Clip({ clip, pps }: { clip: TakeClip; pps: number }) {
  const peaks = usePeaks(clip.peaks_id);
  const width = Math.max(4, Math.round(clip.duration_seconds * pps));
  return (
    <div
      className="absolute top-1 bottom-1 overflow-hidden rounded-xs border border-line bg-raised"
      style={{ left: clip.start_seconds * pps, width }}
    >
      <span className="absolute top-0.5 left-1.5 z-10 type-data text-[11px] text-ink-soft">
        {clip.name}
      </span>
      {peaks.kind === "ready" && (
        <PeaksCanvas peaks={peaks.peaks} widthPx={width} className="pt-3" />
      )}
    </div>
  );
}

function blockTitle(draft: Draft, index: number): string {
  const section = draft.sections[index];
  return section === undefined ? "" : sectionTitle(draft, section);
}

function Lane({ children, width }: { children: ReactNode; width: number }) {
  return (
    <div className="relative h-[50px] border-b border-line" style={{ minWidth: width }}>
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
  const beatPeaks = usePeaks(beat?.files.peaks_id ?? null);
  const bpm = link?.bpm ?? null;
  const pps = pixelsPerSecond(bpm, wide ? PIXELS_PER_BAR.wide : PIXELS_PER_BAR.phone);
  const blocks = sectionBlocks(studio.draft);
  const sectionBars = blocks.reduce((sum, block) => sum + block.bars, 0);
  const lanes = takeLanes(takes.data?.items ?? []);
  const beatSeconds = (beat?.duration_ms ?? 0) / MS_PER_SECOND;
  const seconds = timelineSeconds({
    beat_seconds: beatSeconds,
    section_bars: sectionBars,
    bpm,
    lanes,
  });
  const width = Math.max(320, Math.ceil(seconds * pps) + 40);

  const seekAt = (event: PointerEvent<HTMLDivElement>) => {
    const bounds = event.currentTarget.getBoundingClientRect();
    transport.seek(Math.max(0, (event.clientX - bounds.left) / pps));
  };

  if (link === null) {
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

  const sectionPx = bpm === null ? null : barSeconds(bpm) * pps;
  return (
    <div className="relative min-h-0 flex-1 overflow-auto" data-testid="timeline-lanes">
      <div className="relative flex min-w-full" style={{ width: width + 164 }}>
        <div className="sticky left-0 z-20 flex w-24 shrink-0 flex-col bg-surface min-[900px]:w-[164px]">
          <div className="flex h-6 items-center border-r border-b border-line px-3 type-data text-[11px] text-ink-faint">
            {bpm === null ? "Time" : "Bar"}
          </div>
          <div className="flex h-7 items-center border-r border-b border-line px-3 type-data text-[11px] text-ink-faint">
            Song
          </div>
          <LaneHeader icon={AudioWaveform} label="Beat" note={link.title} />
          {LANE_ROLES.map(({ role, label, icon }) => (
            <LaneHeader
              key={role}
              icon={icon}
              label={label}
              note={
                lanes[role].length === 0
                  ? "No takes"
                  : `${String(lanes[role].length)} take${lanes[role].length === 1 ? "" : "s"}`
              }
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
            <TimelineRuler startSeconds={0} widthPx={width} pixelsPerSecond={pps} bpm={bpm} />
          </div>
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
                  style={{ left: block.start_bar * sectionPx, width: block.bars * sectionPx - 2 }}
                >
                  <b className="font-semibold">{blockTitle(studio.draft, block.section_index)}</b>
                  <span className="text-ink-faint">
                    {block.written ? String(block.bars) : "not written"}
                  </span>
                </div>
              ))}
          </div>
          <Lane width={width}>
            {beatPeaks.kind === "ready" && (
              <div className="absolute top-1 bottom-1 left-0 overflow-hidden rounded-xs bg-raised">
                <PeaksCanvas
                  peaks={beatPeaks.peaks}
                  widthPx={Math.max(4, Math.round(beatSeconds * pps))}
                />
              </div>
            )}
            {beatPeaks.kind !== "ready" && (
              <span className="absolute inset-y-0 left-2 flex items-center type-label text-ink-faint">
                {beatPeaks.kind === "error"
                  ? "Couldn't load the beat's waveform"
                  : "Loading the beat"}
              </span>
            )}
          </Lane>
          {LANE_ROLES.map(({ role }) => (
            <Lane key={role} width={width}>
              {lanes[role].map((clip) => (
                <Clip key={clip.id} clip={clip} pps={pps} />
              ))}
            </Lane>
          ))}
          <Playhead pixelsPerSecond={pps} />
        </div>
      </div>
      <p className="sr-only">
        {formatDuration(seconds)} long, {String(sectionBars)} bars of lyrics
      </p>
    </div>
  );
}

function DockHeader({ onClose }: { onClose: () => void }) {
  const studio = useStudio();
  const { link } = useStudioBeat();
  const bpm = link?.bpm ?? null;
  const bars = sectionBlocks(studio.draft).reduce((sum, block) => sum + block.bars, 0);
  return (
    <div className="flex h-11 shrink-0 items-center gap-3 border-b border-line px-4">
      <h2 className="type-heading">Timeline</h2>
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
          <SheetTitle className="sr-only">Timeline</SheetTitle>
          <DockHeader onClose={close} />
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
      style={{ height: clampDockHeight(timeline.heightPx, window.innerHeight) }}
    >
      <ResizeHandle />
      <DockHeader onClose={close} />
      <TimelineView wide />
    </section>
  );
}
