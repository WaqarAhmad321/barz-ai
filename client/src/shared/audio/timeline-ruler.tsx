import { cn } from "@/shared/lib/utils";
import { rulerTicks } from "./musical-time";

export interface TimelineRulerProps {
  readonly startSeconds: number;
  readonly widthPx: number;
  readonly pixelsPerSecond: number;
  readonly bpm?: number | null;
  readonly beatsPerBar?: number;
  readonly originSeconds?: number;
  readonly className?: string;
}

const RULER_HEIGHT_PX = 24;

export function TimelineRuler({
  startSeconds,
  widthPx,
  pixelsPerSecond,
  bpm,
  beatsPerBar,
  originSeconds,
  className,
}: TimelineRulerProps) {
  const ticks = rulerTicks({
    startSeconds,
    endSeconds: startSeconds + widthPx / Math.max(pixelsPerSecond, Number.EPSILON),
    pixelsPerSecond,
    bpm: bpm ?? null,
    ...(beatsPerBar === undefined ? {} : { beatsPerBar }),
    ...(originSeconds === undefined ? {} : { originSeconds }),
  });
  return (
    <div
      aria-hidden
      style={{ height: RULER_HEIGHT_PX }}
      className={cn("relative overflow-hidden border-b border-line select-none", className)}
    >
      {ticks.map((tick) => (
        <div
          key={`${tick.kind}-${tick.seconds}`}
          className="absolute top-0 bottom-0 left-0"
          style={{ transform: `translateX(${(tick.seconds - startSeconds) * pixelsPerSecond}px)` }}
        >
          <span
            className={cn(
              "absolute bottom-0 left-0 w-px bg-ink-faint",
              tick.kind === "beat" ? "h-1.5 opacity-60" : "h-3",
            )}
          />
          {tick.label !== null && (
            <span className="absolute top-0.5 left-1 type-data whitespace-nowrap text-ink-faint">
              {tick.label}
            </span>
          )}
        </div>
      ))}
    </div>
  );
}
