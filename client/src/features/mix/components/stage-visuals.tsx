import { cn } from "@/shared/lib/utils";
import {
  compressorOutputDb,
  logFrequencies,
  responseDb,
  type Biquad,
  type CompressorStep,
} from "../lib/eq-response";
import type { EffectFamily } from "../lib/stage-registry";

const WIDTH = 240;
const HEIGHT = 96;
const MIN_HZ = 20;
const MAX_HZ = 20_000;
const RANGE_DB = 18;
const POINTS = 120;
const FREQ_TICKS = [
  { hz: 100, label: "100" },
  { hz: 1000, label: "1k" },
  { hz: 10_000, label: "10k" },
] as const;
const DB_TICKS = [-12, 0, 12] as const;
const TRANSFER_FLOOR_DB = -60;

const STROKE: Record<EffectFamily, string> = {
  repair: "stroke-fx-repair",
  eq: "stroke-fx-eq",
  dynamics: "stroke-fx-dynamics",
  character: "stroke-fx-character",
  space: "stroke-fx-space",
};

const FILL: Record<EffectFamily, string> = {
  repair: "fill-fx-repair/15",
  eq: "fill-fx-eq/15",
  dynamics: "fill-fx-dynamics/15",
  character: "fill-fx-character/15",
  space: "fill-fx-space/15",
};

function xOfHz(hz: number): number {
  return (Math.log(hz / MIN_HZ) / Math.log(MAX_HZ / MIN_HZ)) * WIDTH;
}

function yOfDb(db: number): number {
  const clamped = Math.max(-RANGE_DB, Math.min(RANGE_DB, db));
  return HEIGHT / 2 - (clamped / RANGE_DB) * (HEIGHT / 2);
}

function linePath(points: readonly (readonly [number, number])[]): string {
  return points
    .map(([x, y], index) => `${index === 0 ? "M" : "L"}${x.toFixed(1)} ${y.toFixed(1)}`)
    .join(" ");
}

// The summed magnitude response of the filters, on a log frequency axis (20 Hz to 20 kHz,
// ±18 dB).
export function ResponseCurve({
  filters,
  family,
  label,
}: {
  readonly filters: readonly Biquad[];
  readonly family: EffectFamily;
  readonly label: string;
}) {
  const points = logFrequencies(POINTS, MIN_HZ, MAX_HZ).map(
    (hz) => [xOfHz(hz), yOfDb(responseDb(filters, hz))] as const,
  );
  const line = linePath(points);
  const zero = yOfDb(0);
  return (
    <svg
      role="img"
      aria-label={label}
      viewBox={`0 0 ${WIDTH} ${HEIGHT}`}
      className="h-24 w-full rounded-sm bg-page"
      preserveAspectRatio="none"
    >
      {FREQ_TICKS.map(({ hz }) => (
        <line
          key={hz}
          x1={xOfHz(hz)}
          x2={xOfHz(hz)}
          y1={0}
          y2={HEIGHT}
          className="stroke-line"
          vectorEffect="non-scaling-stroke"
        />
      ))}
      {DB_TICKS.map((db) => (
        <line
          key={db}
          x1={0}
          x2={WIDTH}
          y1={yOfDb(db)}
          y2={yOfDb(db)}
          className={db === 0 ? "stroke-control" : "stroke-line"}
          strokeDasharray={db === 0 ? undefined : "2 3"}
          vectorEffect="non-scaling-stroke"
        />
      ))}
      <path
        d={`${line} L${WIDTH} ${zero} L0 ${zero} Z`}
        className={cn(FILL[family], "stroke-none")}
      />
      <path
        d={line}
        fill="none"
        strokeWidth={2}
        strokeLinejoin="round"
        className={STROKE[family]}
        vectorEffect="non-scaling-stroke"
      />
    </svg>
  );
}

export function FrequencyScale() {
  return (
    <div aria-hidden className="relative h-4 type-data text-ink-faint">
      {FREQ_TICKS.map(({ hz, label }) => (
        <span
          key={hz}
          className="absolute -translate-x-1/2"
          style={{ left: `${((xOfHz(hz) / WIDTH) * 100).toFixed(1)}%` }}
        >
          {label}
        </span>
      ))}
    </div>
  );
}

// Output level against input level, −60 to 0 dB on both axes; the dashed diagonal is 1:1.
export function TransferCurve({
  steps,
  family,
  label,
}: {
  readonly steps: readonly CompressorStep[];
  readonly family: EffectFamily;
  readonly label: string;
}) {
  const size = HEIGHT;
  const scale = (db: number) => ((db - TRANSFER_FLOOR_DB) / -TRANSFER_FLOOR_DB) * size;
  const points = Array.from({ length: 61 }, (_, index) => {
    const input = TRANSFER_FLOOR_DB + index;
    return [scale(input), size - scale(compressorOutputDb(input, steps))] as const;
  });
  return (
    <svg
      role="img"
      aria-label={label}
      viewBox={`0 0 ${size} ${size}`}
      className="size-24 shrink-0 rounded-sm bg-page"
    >
      <line x1={0} y1={size} x2={size} y2={0} className="stroke-control" strokeDasharray="2 3" />
      {steps.map(({ thresholdDb }) => (
        <line
          key={thresholdDb}
          x1={scale(thresholdDb)}
          x2={scale(thresholdDb)}
          y1={0}
          y2={size}
          className="stroke-line"
        />
      ))}
      <path
        d={linePath(points)}
        fill="none"
        strokeWidth={2}
        strokeLinejoin="round"
        className={STROKE[family]}
      />
    </svg>
  );
}
