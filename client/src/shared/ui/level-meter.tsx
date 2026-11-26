import { cn } from "@/shared/lib/utils";
import {
  DEFAULT_FLOOR_DB,
  DEFAULT_SEGMENTS,
  levelToSegments,
  segmentIndexFor,
  segmentThresholds,
  type SegmentState,
} from "./level-segments";

const SEGMENT_CLASS: Record<SegmentState, string> = {
  off: "bg-meter-off",
  ok: "bg-meter-ok",
  hot: "bg-meter-hot",
  clip: "bg-meter-clip",
};

export interface LevelMeterProps {
  readonly levelDb: number;
  readonly holdDb?: number | null;
  readonly clipped: boolean;
  readonly onClearClip: () => void;
  readonly clipLabel: string;
  readonly orientation?: "vertical" | "horizontal";
  readonly segments?: number;
  readonly floorDb?: number;
  readonly className?: string;
}

export function LevelMeter({
  levelDb,
  holdDb = null,
  clipped,
  onClearClip,
  clipLabel,
  orientation = "horizontal",
  segments = DEFAULT_SEGMENTS,
  floorDb = DEFAULT_FLOOR_DB,
  className,
}: LevelMeterProps) {
  const states = levelToSegments(levelDb, segments, floorDb);
  const holdIndex = holdDb === null ? -1 : segmentIndexFor(holdDb, segments, floorDb);
  const holdState =
    holdDb === null ? undefined : levelToSegments(holdDb, segments, floorDb)[holdIndex];
  const thresholds = segmentThresholds(segments, floorDb);
  const vertical = orientation === "vertical";
  return (
    <div className={cn("flex items-center gap-1.5", vertical && "flex-col-reverse", className)}>
      <div
        aria-hidden
        className={cn(
          "flex gap-px rounded-xs bg-well p-1",
          vertical ? "h-40 w-3 flex-col-reverse" : "h-3 w-40",
        )}
      >
        {states.map((state, index) => (
          <span
            key={thresholds[index]}
            className={cn(
              "flex-1 rounded-[1px]",
              SEGMENT_CLASS[state],
              index === holdIndex &&
                state === "off" &&
                holdState !== undefined &&
                SEGMENT_CLASS[holdState],
            )}
          />
        ))}
      </div>
      <button
        type="button"
        onClick={onClearClip}
        disabled={!clipped}
        aria-label={clipped ? `${clipLabel}. Clear clip` : "No clipping"}
        className="relative flex size-6 items-center justify-center rounded-full after:absolute after:-inset-2.5 after:content-[''] disabled:cursor-default"
      >
        <span className={cn("size-2.5 rounded-full", clipped ? "bg-meter-clip" : "bg-meter-off")} />
      </button>
      <span className="sr-only" aria-live="polite">
        {clipped ? clipLabel : ""}
      </span>
    </div>
  );
}
