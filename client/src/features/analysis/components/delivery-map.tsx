import type { KeyboardEvent } from "react";
import type { TakeAnalysis } from "@barz/shared";
import { cn } from "@/shared/lib/utils";
import { tickTone, type TickTone } from "@/shared/studio/tick-tone";
import { barNote, barTitle, breathsIn, classInfo, rowSpan, wordsOf } from "../lib/delivery";

const VIEW_WIDTH = 1000;
const VIEW_HEIGHT = 40;
const TICK_WIDTH = 4;

const TICK_CLASS: Record<TickTone, string> = {
  on: "fill-ink-faint stroke-ink-faint",
  early: "fill-timing-early stroke-timing-early",
  late: "fill-timing-late stroke-timing-late",
  unknown: "fill-ink-soft stroke-ink-soft",
};

const LABEL_CLASS: Record<TickTone, string> = {
  on: "text-ink-soft",
  early: "text-timing-early",
  late: "text-timing-late",
  unknown: "text-ink-faint",
};

export interface DeliveryMapProps {
  readonly analysis: TakeAnalysis;
  readonly beats: readonly number[];
  readonly offsetMs: number;
  readonly selected: number;
  readonly onSelect: (index: number) => void;
  readonly onOpen: (index: number) => void;
}

// One row per performed bar on its own stretch of the beat grid: a tick per word where it
// was sung, coloured by where it sat against the take's pocket, hollow when it was unclear.
export function DeliveryMap({
  analysis,
  beats,
  offsetMs,
  selected,
  onSelect,
  onOpen,
}: DeliveryMapProps) {
  const { summary } = analysis;

  function onKeyDown(event: KeyboardEvent<HTMLButtonElement>, index: number) {
    const step =
      event.key === "ArrowRight" || event.key === "ArrowDown"
        ? 1
        : event.key === "ArrowLeft" || event.key === "ArrowUp"
          ? -1
          : 0;
    if (step === 0) {
      return;
    }
    event.preventDefault();
    const next = Math.max(0, Math.min(analysis.bars.length - 1, index + step));
    onSelect(next);
    event.currentTarget.closest("ol")?.querySelectorAll("button")[next]?.focus();
  }

  return (
    <ol aria-label="Delivery map" className="grid gap-1">
      {analysis.bars.map((bar, index) => {
        const info = classInfo(bar.bar_class);
        const span = rowSpan(bar, offsetMs, beats);
        const width = span.endMs - span.startMs;
        const x = (ms: number) => ((ms - span.startMs) / width) * VIEW_WIDTH;
        const words = wordsOf(analysis.words, bar);
        const note = barNote(bar);
        const title = barTitle(bar, index);
        return (
          <li key={`${bar.ref}:${String(bar.occurrence)}`}>
            <button
              type="button"
              aria-current={index === selected ? "true" : undefined}
              aria-label={`${title}: ${info.label}. ${note}`}
              tabIndex={index === selected ? 0 : -1}
              className={cn(
                "grid w-full items-center gap-3 rounded-md px-2 py-1.5 text-left sm:grid-cols-[9rem_1fr_16rem]",
                "hover:bg-surface focus-visible:outline-2 focus-visible:outline-ring",
                index === selected && "bg-surface",
              )}
              onClick={() => {
                onSelect(index);
                onOpen(index);
              }}
              onKeyDown={(event) => {
                onKeyDown(event, index);
              }}
            >
              <span className="flex items-baseline gap-2">
                <span className="type-label text-ink">{title}</span>
                <span className={cn("type-data", LABEL_CLASS[info.tone])}>
                  <span aria-hidden>{info.glyph} </span>
                  {info.label}
                  {bar.subdivision === "triplet" && <span title="Triplet feel"> · 3</span>}
                </span>
              </span>
              <svg
                aria-hidden
                viewBox={`0 0 ${String(VIEW_WIDTH)} ${String(VIEW_HEIGHT)}`}
                preserveAspectRatio="none"
                className="h-10 w-full rounded-sm bg-page"
              >
                {span.stepLines.map((line) => (
                  <line
                    key={`s${String(line)}`}
                    x1={x(line)}
                    x2={x(line)}
                    y1={14}
                    y2={26}
                    className="stroke-line"
                    vectorEffect="non-scaling-stroke"
                  />
                ))}
                {span.beatLines.map((line) => (
                  <line
                    key={`b${String(line)}`}
                    x1={x(line)}
                    x2={x(line)}
                    y1={4}
                    y2={36}
                    className="stroke-ink-faint"
                    vectorEffect="non-scaling-stroke"
                  />
                ))}
                {words.map((word) => {
                  const tone = tickTone(word, summary.pocket_ms, summary.tolerance_ms);
                  const unclear = word.clarity_flags.length > 0;
                  return (
                    <rect
                      key={word.index}
                      x={x(word.beat_time_ms) - TICK_WIDTH / 2}
                      y={8}
                      width={TICK_WIDTH}
                      height={24}
                      className={cn(TICK_CLASS[tone], unclear && "fill-transparent")}
                      vectorEffect="non-scaling-stroke"
                    />
                  );
                })}
                {breathsIn(analysis.pauses, span, offsetMs).map((pause) => (
                  <circle
                    key={pause.start_ms}
                    cx={x(pause.start_ms + offsetMs)}
                    cy={20}
                    r={5}
                    className="fill-transparent stroke-ink-soft"
                    vectorEffect="non-scaling-stroke"
                  />
                ))}
              </svg>
              <span className="type-body text-ink-soft">{note}</span>
            </button>
          </li>
        );
      })}
    </ol>
  );
}
