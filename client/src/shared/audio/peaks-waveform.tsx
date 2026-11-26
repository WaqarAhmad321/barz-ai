import { CircleAlert } from "lucide-react";
import { useEffect, useRef, useState, type PointerEvent as ReactPointerEvent } from "react";
import { cn } from "@/shared/lib/utils";
import { Button } from "@/shared/ui/button";
import { formatDuration } from "./musical-time";
import { peaksDurationSeconds, resamplePeaks, type PeaksDocument } from "./peaks";
import {
  BAR_GAP_PX,
  BAR_RADIUS_PX,
  BAR_WIDTH_PX,
  MIN_BAR_HEIGHT_PX,
  barCount,
  extendSelection,
  isSeekKey,
  secondsAtOffset,
  seekTarget,
  stepSeconds,
} from "./waveform-geometry";

export type WaveformHeight = 40 | 64 | 120;

export type WaveformState =
  | { readonly kind: "ready"; readonly peaks: PeaksDocument }
  | { readonly kind: "loading" }
  | { readonly kind: "processing"; readonly label: string }
  | { readonly kind: "error"; readonly onRetry: () => void };

export interface TimeRange {
  readonly start: number;
  readonly end: number;
}

export interface PeaksWaveformProps {
  readonly label: string;
  readonly state: WaveformState;
  readonly height: WaveformHeight;
  readonly positionSeconds: number;
  readonly onSeek: (seconds: number) => void;
  readonly selection?: TimeRange | null;
  readonly onSelectionChange?: (range: TimeRange | null) => void;
  readonly pixelsPerSecond?: number;
  readonly bpm?: number | null;
  readonly className?: string;
}

const MIN_DRAG_PX = 4;
const PERCENT = 100;

function themeColor(element: Element, token: string): string {
  return getComputedStyle(element).getPropertyValue(token).trim();
}

function drawBars(canvas: HTMLCanvasElement, bars: readonly number[], color: string): void {
  const context = canvas.getContext("2d");
  if (context === null) {
    return;
  }
  const ratio = window.devicePixelRatio;
  const width = canvas.clientWidth;
  const height = canvas.clientHeight;
  canvas.width = Math.round(width * ratio);
  canvas.height = Math.round(height * ratio);
  context.setTransform(ratio, 0, 0, ratio, 0, 0);
  context.clearRect(0, 0, width, height);
  context.fillStyle = color;
  bars.forEach((peak, index) => {
    const barHeight = Math.max(MIN_BAR_HEIGHT_PX, peak * height);
    const x = index * (BAR_WIDTH_PX + BAR_GAP_PX);
    context.beginPath();
    context.roundRect(x, (height - barHeight) / 2, BAR_WIDTH_PX, barHeight, BAR_RADIUS_PX);
    context.fill();
  });
}

function useThemeVersion(): number {
  const [version, setVersion] = useState(0);
  useEffect(() => {
    const observer = new MutationObserver(() => {
      setVersion((current) => current + 1);
    });
    observer.observe(document.documentElement, {
      attributes: true,
      attributeFilter: ["class", "data-theme"],
    });
    return () => {
      observer.disconnect();
    };
  }, []);
  return version;
}

function useElementWidth(element: HTMLElement | null): number {
  const [width, setWidth] = useState(0);
  useEffect(() => {
    if (element === null) {
      return;
    }
    const observer = new ResizeObserver(([entry]) => {
      setWidth(entry?.contentRect.width ?? 0);
    });
    observer.observe(element);
    return () => {
      observer.disconnect();
    };
  }, [element]);
  return width;
}

function ShimmerBlock({ height, label }: { height: WaveformHeight; label: string | null }) {
  return (
    <div role="status" className="flex flex-col gap-1.5">
      <div style={{ height }} className="animate-pulse rounded-xs bg-raised" aria-hidden />
      {label === null ? (
        <span className="sr-only">Loading audio</span>
      ) : (
        <span className="type-label">{label}</span>
      )}
    </div>
  );
}

function valueText(position: number, duration: number, selection: TimeRange | null): string {
  const where = `${formatDuration(position)} of ${formatDuration(duration)}`;
  return selection === null
    ? where
    : `${where}, selected ${formatDuration(selection.start)} to ${formatDuration(selection.end)}`;
}

function ReadyWaveform({
  label,
  peaks,
  height,
  positionSeconds,
  onSeek,
  selection,
  onSelectionChange,
  pixelsPerSecond,
  bpm,
  className,
}: Omit<PeaksWaveformProps, "state"> & { peaks: PeaksDocument }) {
  const [frame, setFrame] = useState<HTMLDivElement | null>(null);
  const baseCanvas = useRef<HTMLCanvasElement>(null);
  const playedCanvas = useRef<HTMLCanvasElement>(null);
  const drag = useRef<{ startX: number; startSeconds: number; selecting: boolean } | null>(null);
  const themeVersion = useThemeVersion();
  const frameWidth = useElementWidth(frame);
  const duration = peaksDurationSeconds(peaks);
  const width = pixelsPerSecond === undefined ? frameWidth : Math.ceil(duration * pixelsPerSecond);
  const played = duration > 0 ? Math.min(1, Math.max(0, positionSeconds / duration)) : 0;

  useEffect(() => {
    const base = baseCanvas.current;
    const top = playedCanvas.current;
    if (base === null || top === null || width === 0) {
      return;
    }
    const bars = resamplePeaks(peaks.data, barCount(width));
    drawBars(base, bars, themeColor(base, "--ink-faint"));
    drawBars(top, bars, themeColor(top, "--ink"));
  }, [peaks, width, height, themeVersion]);

  const secondsAt = (clientX: number): number => {
    const bounds = baseCanvas.current?.getBoundingClientRect();
    return bounds === undefined
      ? 0
      : secondsAtOffset(clientX - bounds.left, bounds.width, duration);
  };

  const onPointerDown = (event: ReactPointerEvent<HTMLDivElement>) => {
    event.currentTarget.setPointerCapture(event.pointerId);
    drag.current = {
      startX: event.clientX,
      startSeconds: secondsAt(event.clientX),
      selecting: false,
    };
  };

  const onPointerMove = (event: ReactPointerEvent<HTMLDivElement>) => {
    const current = drag.current;
    if (current === null) {
      return;
    }
    if (
      onSelectionChange !== undefined &&
      Math.abs(event.clientX - current.startX) >= MIN_DRAG_PX
    ) {
      current.selecting = true;
      const here = secondsAt(event.clientX);
      onSelectionChange({
        start: Math.min(here, current.startSeconds),
        end: Math.max(here, current.startSeconds),
      });
      return;
    }
    if (onSelectionChange === undefined) {
      onSeek(secondsAt(event.clientX));
    }
  };

  const onPointerUp = (event: ReactPointerEvent<HTMLDivElement>) => {
    const current = drag.current;
    drag.current = null;
    if (current === null || current.selecting) {
      return;
    }
    onSelectionChange?.(null);
    onSeek(secondsAt(event.clientX));
  };

  return (
    <div className={cn("overflow-x-auto", className)} ref={setFrame}>
      <div
        role="slider"
        tabIndex={0}
        aria-label={label}
        aria-valuemin={0}
        aria-valuemax={Math.round(duration)}
        aria-valuenow={Math.round(positionSeconds)}
        aria-valuetext={valueText(positionSeconds, duration, selection ?? null)}
        onKeyDown={(event) => {
          const range = selection ?? null;
          if (event.key === "Escape" && onSelectionChange !== undefined && range !== null) {
            event.preventDefault();
            onSelectionChange(null);
            return;
          }
          if (!isSeekKey(event.key)) {
            return;
          }
          event.preventDefault();
          const step = stepSeconds(bpm);
          if (event.shiftKey && onSelectionChange !== undefined) {
            onSelectionChange(extendSelection(range, event.key, positionSeconds, duration, step));
            return;
          }
          onSeek(seekTarget(event.key, positionSeconds, duration, step));
        }}
        onPointerDown={onPointerDown}
        onPointerMove={onPointerMove}
        onPointerUp={onPointerUp}
        onPointerCancel={() => {
          drag.current = null;
        }}
        style={{ height, width: pixelsPerSecond === undefined ? "100%" : width }}
        className="relative cursor-pointer touch-none rounded-xs focus-visible:outline-offset-2"
      >
        {selection !== null && selection !== undefined && duration > 0 && (
          <div
            aria-hidden
            className="absolute inset-y-0 bg-selection"
            style={{
              left: `${(selection.start / duration) * PERCENT}%`,
              width: `${((selection.end - selection.start) / duration) * PERCENT}%`,
            }}
          />
        )}
        <canvas ref={baseCanvas} aria-hidden className="absolute inset-0 size-full" />
        <canvas
          ref={playedCanvas}
          aria-hidden
          className="absolute inset-0 size-full"
          style={{ clipPath: `inset(0 ${(1 - played) * PERCENT}% 0 0)` }}
        />
        <div
          aria-hidden
          className="absolute inset-y-0 left-0 w-0.5 bg-ink"
          style={{ left: `calc(${played * PERCENT}% - 1px)` }}
        />
      </div>
    </div>
  );
}

export function PeaksWaveform(props: PeaksWaveformProps) {
  const { state, height } = props;
  switch (state.kind) {
    case "loading":
      return <ShimmerBlock height={height} label={null} />;
    case "processing":
      return <ShimmerBlock height={height} label={state.label} />;
    case "error":
      return (
        <div
          style={{ minHeight: height }}
          className="flex items-center gap-3 rounded-xs border border-line px-3"
          aria-live="polite"
        >
          <CircleAlert className="size-4 shrink-0 text-danger" strokeWidth={1.75} aria-hidden />
          <span className="type-ui text-ink">Couldn't load audio.</span>
          <Button variant="secondary" size="dense" onClick={state.onRetry}>
            Retry
          </Button>
        </div>
      );
    case "ready":
      return <ReadyWaveform {...props} peaks={state.peaks} />;
  }
}
