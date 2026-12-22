import {
  useCallback,
  useEffect,
  useImperativeHandle,
  useLayoutEffect,
  useMemo,
  useRef,
  useState,
  type KeyboardEvent,
  type PointerEvent,
  type Ref,
} from "react";
import { TimelineRuler } from "@/shared/audio/timeline-ruler";
import { useElementWidth } from "@/shared/audio/use-element-width";
import type { BarClock } from "@/shared/studio/draft-bars";
import { dbToGain } from "../lib/bounce-plan";
import type { WavePiece } from "../lib/draw-lane";
import {
  findRegion,
  inTimeOrder,
  movedBy,
  moveRegion,
  regionEnd,
  trimEnd,
  trimStart,
  type Edit,
  type Region,
} from "../lib/edit-model";
import type { EditorPlayer } from "../lib/editor-player";
import { EDIT_SAMPLE_RATE } from "../lib/schedule";
import { snapSeconds, snapStepSeconds, type SnapChoice } from "../lib/snap";
import { usePlayerFrame, usePlayerState } from "../lib/use-player";
import {
  clampZoom,
  formatPlace,
  formatShift,
  gridLines,
  openingZoom,
  ZOOM_STEP,
  type View,
} from "../lib/view";
import { summarize, type WaveSummary } from "../lib/wave-summary";
import { LaneCanvas } from "./lane-canvas";
import { RegionBox, type DragKind } from "./region-box";

const DRAG_THRESHOLD_PX = 3;
const FOLLOW_MARGIN = 0.1;
const LEAD_PX = 48;
const SECONDS_PER_SAMPLE = 1 / EDIT_SAMPLE_RATE;

interface Drag {
  readonly kind: DragKind;
  readonly region: Region;
  readonly from: Edit;
  readonly startX: number;
  readonly startScroll: number;
  readonly moved: boolean;
  readonly preview: Edit;
}

export interface TimelineControls {
  zoom(direction: 1 | -1): void;
  fit(): void;
}

export interface EditorTimelineProps {
  readonly edit: Edit;
  readonly selectedId: number | null;
  readonly player: EditorPlayer;
  readonly vocal: AudioBuffer;
  readonly beat: AudioBuffer | null;
  readonly clock: BarClock | null;
  readonly snap: SnapChoice;
  readonly controlsRef: Ref<TimelineControls>;
  readonly onSelect: (id: number | null) => void;
  readonly onCommit: (edit: Edit) => void;
  readonly onPreview: (edit: Edit | null) => void;
  readonly onTogglePlay: () => void;
}

function piecesOf(edit: Edit, ghost: boolean): WavePiece[] {
  const regions = edit.regions.map((region) => ({
    start_seconds: region.start * SECONDS_PER_SAMPLE,
    source_seconds: region.source * SECONDS_PER_SAMPLE,
    length_seconds: region.length * SECONDS_PER_SAMPLE,
    gain: dbToGain(region.gain_db),
    fill: "--raised",
    color: region.muted ? "--control" : "--ink",
  }));
  return ghost
    ? [
        {
          start_seconds: edit.take.start * SECONDS_PER_SAMPLE,
          source_seconds: 0,
          length_seconds: edit.take.length * SECONDS_PER_SAMPLE,
          gain: 1,
          fill: null,
          color: "--line",
        },
        ...regions,
      ]
    : regions;
}

// The beat and the vocal on one bar grid: click to place the playhead, drag a region to move it,
// drag its edges to trim it.
export function EditorTimeline({
  edit,
  selectedId,
  player,
  vocal,
  beat,
  clock,
  snap,
  controlsRef,
  onSelect,
  onCommit,
  onPreview,
  onTogglePlay,
}: EditorTimelineProps) {
  const scroller = useRef<HTMLDivElement>(null);
  const [measured, setMeasured] = useState<HTMLDivElement | null>(null);
  const attach = useCallback((element: HTMLDivElement | null) => {
    scroller.current = element;
    setMeasured(element);
  }, []);
  const playhead = useRef<HTMLDivElement>(null);
  const width = useElementWidth(measured);
  const [zoom, setZoom] = useState<number | null>(null);
  const [scroll, setScroll] = useState(0);
  const [drag, setDrag] = useState<Drag | null>(null);
  const pendingScroll = useRef<number | null>(null);
  const { loop } = usePlayerState(player);
  const vocalWave = useMemo<WaveSummary>(() => summarize(vocal.getChannelData(0)), [vocal]);
  const beatWave = useMemo(
    () => (beat === null ? null : summarize(beat.getChannelData(0))),
    [beat],
  );

  const takeStart = edit.take.start * SECONDS_PER_SAMPLE;
  const takeSeconds = edit.take.length * SECONDS_PER_SAMPLE;
  const originSeconds = edit.bounds.start * SECONDS_PER_SAMPLE;
  const totalSeconds = (edit.bounds.end - edit.bounds.start) * SECONDS_PER_SAMPLE;
  const pps = zoom ?? openingZoom(Math.max(320, width), takeSeconds);
  const contentPx = Math.max(width, Math.ceil(totalSeconds * pps));
  const view = useMemo<View>(
    () => ({
      origin_seconds: originSeconds,
      pixels_per_second: pps,
      scroll_px: scroll,
      width_px: width,
    }),
    [originSeconds, pps, scroll, width],
  );
  const lines = useMemo(
    () => gridLines(clock, view, snapStepSeconds(clock, snap)),
    [clock, view, snap],
  );
  const shown = drag?.preview ?? edit;
  const vocalPieces = useMemo(() => piecesOf(shown, true), [shown]);
  const beatPieces = useMemo<WavePiece[]>(
    () =>
      beat === null
        ? []
        : [
            {
              start_seconds: 0,
              source_seconds: 0,
              length_seconds: beat.duration,
              gain: 1,
              fill: null,
              color: "--ink-faint",
            },
          ],
    [beat],
  );
  const px = (seconds: number) => (seconds - originSeconds) * pps;

  const placePlayhead = (seconds: number) => {
    if (playhead.current !== null) {
      playhead.current.style.transform = `translateX(${String(px(seconds))}px)`;
    }
  };
  usePlayerFrame(player, (seconds, playing) => {
    placePlayhead(seconds);
    const element = scroller.current;
    if (element === null || !playing || drag !== null) {
      return;
    }
    const x = px(seconds) - element.scrollLeft;
    if (x > element.clientWidth * (1 - FOLLOW_MARGIN) || x < 0) {
      element.scrollLeft = px(seconds) - element.clientWidth * FOLLOW_MARGIN;
    }
  });

  // Opens on the take rather than on an empty intro, and keeps the zoom's centre in place.
  const opened = useRef(false);
  useLayoutEffect(() => {
    const element = scroller.current;
    if (element === null || width === 0) {
      return;
    }
    if (!opened.current) {
      opened.current = true;
      pendingScroll.current = px(takeStart) - LEAD_PX;
    }
    if (pendingScroll.current !== null) {
      element.scrollLeft = pendingScroll.current;
      pendingScroll.current = null;
    }
    placePlayhead(player.position());
  });

  const zoomTo = (next: number, anchorPx: number) => {
    const target = clampZoom(next);
    const seconds = (scroll + anchorPx) / pps;
    pendingScroll.current = seconds * target - anchorPx;
    setZoom(target);
  };
  const zoomBy = (factor: number, pointerPx: number | null) => {
    const playheadPx = px(player.position()) - scroll;
    const visible = playheadPx >= 0 && playheadPx <= width;
    zoomTo(pps * factor, pointerPx ?? (visible ? playheadPx : width / 2));
  };
  const zoomByRef = useRef(zoomBy);
  useEffect(() => {
    zoomByRef.current = zoomBy;
  });
  useImperativeHandle(controlsRef, () => ({
    zoom: (direction) => {
      zoomBy(direction > 0 ? ZOOM_STEP : 1 / ZOOM_STEP, null);
    },
    fit: () => {
      const target = clampZoom((width - 2 * LEAD_PX) / takeSeconds);
      pendingScroll.current = (takeStart - originSeconds) * target - LEAD_PX;
      setZoom(target);
    },
  }));
  // React's wheel listener is passive, so Ctrl+wheel would zoom the whole page instead.
  useEffect(() => {
    if (measured === null) {
      return;
    }
    const onWheel = (event: WheelEvent) => {
      if (event.ctrlKey || event.metaKey) {
        event.preventDefault();
        const x = event.clientX - measured.getBoundingClientRect().left;
        zoomByRef.current(Math.exp(-event.deltaY / 300), x);
      }
    };
    measured.addEventListener("wheel", onWheel, { passive: false });
    return () => {
      measured.removeEventListener("wheel", onWheel);
    };
  }, [measured]);

  const secondsAt = (clientX: number) => {
    const left = scroller.current?.getBoundingClientRect().left ?? 0;
    return originSeconds + (clientX - left + (scroller.current?.scrollLeft ?? 0)) / pps;
  };
  const scrub = (event: PointerEvent<HTMLElement>) => {
    if (event.type === "pointerdown") {
      event.currentTarget.setPointerCapture(event.pointerId);
    }
    if (event.buttons === 1) {
      player.seek(secondsAt(event.clientX));
    }
  };

  const grab = (region: Region, kind: DragKind, event: PointerEvent<HTMLElement>) => {
    if (event.button !== 0) {
      return;
    }
    event.currentTarget.closest<HTMLElement>("[role=option]")?.focus({ preventScroll: true });
    scroller.current?.setPointerCapture(event.pointerId);
    onSelect(region.id);
    setDrag({
      kind,
      region,
      from: edit,
      startX: event.clientX,
      startScroll: scroller.current?.scrollLeft ?? 0,
      moved: false,
      preview: edit,
    });
  };
  const dragTo = (event: PointerEvent<HTMLElement>) => {
    if (drag === null) {
      return;
    }
    const deltaPx =
      event.clientX - drag.startX + (scroller.current?.scrollLeft ?? 0) - drag.startScroll;
    if (!drag.moved && Math.abs(deltaPx) < DRAG_THRESHOLD_PX) {
      return;
    }
    const { region, kind, from } = drag;
    const anchor = kind === "end" ? regionEnd(region) : region.start;
    const home = kind === "move" ? from.take.start + region.source : anchor;
    const raw = anchor * SECONDS_PER_SAMPLE + deltaPx / pps;
    const target = snapSeconds(raw, clock, event.altKey ? "off" : snap, home * SECONDS_PER_SAMPLE);
    const sample = Math.round(target * EDIT_SAMPLE_RATE);
    const change = { move: moveRegion, start: trimStart, end: trimEnd }[kind];
    const preview = change(from, region.id, sample);
    setDrag({ ...drag, moved: true, preview });
    onPreview(preview);
  };
  const drop = (event: PointerEvent<HTMLElement>) => {
    if (drag === null) {
      return;
    }
    setDrag(null);
    onPreview(null);
    if (drag.moved) {
      onCommit(drag.preview);
    } else {
      player.seek(secondsAt(event.clientX));
    }
  };

  const onRegionKey = (event: KeyboardEvent<HTMLElement>) => {
    if (event.key === " ") {
      event.preventDefault();
      event.stopPropagation();
      onTogglePlay();
    }
  };

  const dragged = drag === null ? null : findRegion(shown, drag.region.id);
  return (
    <div
      ref={attach}
      data-testid="editor-timeline"
      className="relative min-h-0 flex-1 overflow-x-auto overflow-y-hidden bg-page [scrollbar-width:thin]"
      onScroll={(event) => {
        setScroll(event.currentTarget.scrollLeft);
      }}
      onPointerMove={dragTo}
      onPointerUp={drop}
      onPointerCancel={() => {
        setDrag(null);
        onPreview(null);
      }}
    >
      <div className="relative flex h-full flex-col" style={{ width: contentPx }}>
        <div
          role="presentation"
          title="Click or drag to move the playhead"
          data-testid="editor-ruler"
          className="relative h-6 shrink-0 cursor-pointer touch-none"
          onPointerDown={scrub}
          onPointerMove={scrub}
        >
          <div className="sticky left-0" style={{ width }}>
            <TimelineRuler
              startSeconds={originSeconds + scroll / pps}
              widthPx={width}
              pixelsPerSecond={pps}
              bpm={clock?.bpm ?? null}
              originSeconds={clock?.origin_seconds ?? 0}
            />
          </div>
        </div>
        <div
          role="presentation"
          className="relative h-[28%] min-h-16 shrink-0 cursor-pointer touch-none border-b border-line bg-surface"
          onPointerDown={scrub}
          onPointerMove={scrub}
        >
          <LaneCanvas
            view={view}
            summary={beatWave}
            sampleRate={beat?.sampleRate ?? EDIT_SAMPLE_RATE}
            pieces={beatPieces}
            lines={lines}
          />
        </div>
        <div className="relative min-h-24 flex-1 py-2">
          <div
            role="listbox"
            aria-label="Vocal regions"
            tabIndex={-1}
            className="relative h-full bg-surface outline-none"
            onPointerDown={(event) => {
              if (event.target === event.currentTarget && event.button === 0) {
                onSelect(null);
                player.seek(secondsAt(event.clientX));
              }
            }}
          >
            <LaneCanvas
              view={view}
              summary={vocalWave}
              sampleRate={EDIT_SAMPLE_RATE}
              pieces={vocalPieces}
              lines={lines}
            />
            {inTimeOrder(shown).map((region, index) => {
              const shift = movedBy(shown, region) * SECONDS_PER_SAMPLE;
              const start = region.start * SECONDS_PER_SAMPLE;
              return (
                <RegionBox
                  key={region.id}
                  label={`Region ${String(index + 1)}, ${formatPlace(start, clock)}, moved ${formatShift(shift)}${region.muted ? ", muted" : ""}`}
                  badge={shift === 0 ? null : formatShift(shift)}
                  leftPx={px(start)}
                  widthPx={region.length * SECONDS_PER_SAMPLE * pps}
                  selected={region.id === selectedId}
                  muted={region.muted}
                  onFocus={() => {
                    onSelect(region.id);
                  }}
                  onGrab={(kind, event) => {
                    grab(region, kind, event);
                  }}
                  onKeyDown={onRegionKey}
                />
              );
            })}
          </div>
        </div>
        {loop !== null && (
          <div
            aria-hidden
            data-testid="editor-loop"
            className="pointer-events-none absolute inset-y-0 border-x border-ink-faint bg-ink/5"
            style={{ left: px(loop.start), width: (loop.end - loop.start) * pps }}
          />
        )}
        {dragged !== null && drag?.moved === true && (
          <div
            aria-hidden
            className="pointer-events-none absolute inset-y-0 z-20 w-px bg-ink"
            style={{
              left: px(
                (drag.kind === "end" ? regionEnd(dragged) : dragged.start) * SECONDS_PER_SAMPLE,
              ),
            }}
          />
        )}
        <div
          ref={playhead}
          aria-hidden
          data-testid="editor-playhead"
          className="pointer-events-none absolute inset-y-0 left-0 z-20 w-0.5 -translate-x-px bg-ink before:absolute before:top-0 before:-left-1 before:border-x-[5px] before:border-t-[7px] before:border-x-transparent before:border-t-ink before:content-['']"
        />
      </div>
    </div>
  );
}
