import { Play, Repeat } from "lucide-react";
import type { TakeAnalysis } from "@barz/shared";
import { Button } from "@/shared/ui/button";
import { Sheet, SheetContent, SheetDescription, SheetHeader, SheetTitle } from "@/shared/ui/sheet";
import { cn } from "@/shared/lib/utils";
import { tickTone, type TickTone } from "@/shared/studio/tick-tone";
import { barNote, barTitle, classInfo, wordsOf, type PerformedBar } from "../lib/delivery";

const PLOT_WIDTH = 300;
const PLOT_HEIGHT = 80;
const ROW_SPACING = 7;
const DEFAULT_RANGE_MS = 120;

const DOT_CLASS: Record<TickTone, string> = {
  on: "fill-ink-soft",
  early: "fill-timing-early",
  late: "fill-timing-late",
  unknown: "fill-ink-faint",
};

function signedMs(value: number | null): string {
  if (value === null) return "–";
  const rounded = Math.round(value);
  return `${rounded > 0 ? "+" : ""}${String(rounded)} ms`;
}

// Words of the bar as plain text, in the order the aligner numbered them.
function wordTexts(text: string | null): string[] {
  if (text === null) return [];
  return text
    .replace(/\[[^\]]*\]/gu, " ")
    .replace(/[()]/gu, " ")
    .split(/\s+/u)
    .filter((word) => /[\p{L}\p{N}]/u.test(word));
}

export interface BarDrawerProps {
  readonly analysis: TakeAnalysis;
  readonly bar: PerformedBar | null;
  readonly index: number;
  readonly lyric: string | null;
  readonly onClose: () => void;
  readonly onPlay: (bar: PerformedBar) => void;
  readonly onLoop: (bar: PerformedBar) => void;
}

export function BarDrawer({
  analysis,
  bar,
  index,
  lyric,
  onClose,
  onPlay,
  onLoop,
}: BarDrawerProps) {
  const { summary } = analysis;
  return (
    <Sheet
      open={bar !== null}
      onOpenChange={(open) => {
        if (!open) onClose();
      }}
    >
      <SheetContent className="overflow-y-auto">
        {bar !== null && (
          <BarDetail
            analysis={analysis}
            bar={bar}
            index={index}
            lyric={lyric}
            pocketMs={summary.pocket_ms}
            toleranceMs={summary.tolerance_ms}
            onPlay={onPlay}
            onLoop={onLoop}
          />
        )}
      </SheetContent>
    </Sheet>
  );
}

function BarDetail({
  analysis,
  bar,
  index,
  lyric,
  pocketMs,
  toleranceMs,
  onPlay,
  onLoop,
}: Omit<BarDrawerProps, "bar" | "onClose"> & {
  readonly bar: PerformedBar;
  readonly pocketMs: number | null;
  readonly toleranceMs: number | null;
}) {
  const info = classInfo(bar.bar_class);
  const words = wordsOf(analysis.words, bar);
  const texts = wordTexts(lyric);
  const range = Math.max(
    DEFAULT_RANGE_MS,
    ...words.map((word) => Math.abs(word.deviation_ms ?? 0)),
  );
  const x = (ms: number) => ((ms + range) / (2 * range)) * PLOT_WIDTH;
  const pocket = pocketMs ?? 0;
  const tolerance = toleranceMs ?? 0;
  const unclear = words.filter((word) => word.clarity_flags.length > 0);

  return (
    <>
      <SheetHeader>
        <SheetTitle>{barTitle(bar, index)}</SheetTitle>
        <SheetDescription>
          <span aria-hidden>{info.glyph} </span>
          {info.label}. {barNote(bar)}
        </SheetDescription>
      </SheetHeader>
      <div className="grid gap-4 px-4 pb-4">
        {lyric !== null && <p className="type-body text-ink">{lyric}</p>}
        <figure className="grid gap-1">
          <svg
            role="img"
            aria-label={`Word timing against the grid: ${words
              .map((word) => signedMs(word.deviation_ms))
              .join(", ")}`}
            viewBox={`0 0 ${String(PLOT_WIDTH)} ${String(PLOT_HEIGHT)}`}
            className="w-full rounded-sm bg-page"
          >
            {toleranceMs !== null && (
              <rect
                x={x(pocket - tolerance)}
                y={0}
                width={x(pocket + tolerance) - x(pocket - tolerance)}
                height={PLOT_HEIGHT}
                className="fill-surface"
              />
            )}
            <line x1={x(0)} x2={x(0)} y1={0} y2={PLOT_HEIGHT} className="stroke-ink-faint" />
            {words.map((word, row) => (
              <circle
                key={word.index}
                cx={x(word.deviation_ms ?? 0)}
                cy={8 + ((row * ROW_SPACING) % (PLOT_HEIGHT - 16))}
                r={4}
                className={DOT_CLASS[tickTone(word, pocketMs, toleranceMs)]}
              />
            ))}
          </svg>
          <figcaption className="type-data text-ink-faint">
            Each dot is a word: left is early, right is late. The shaded band is your pocket
            {toleranceMs === null ? "" : ` ± ${String(Math.round(tolerance))} ms`}.
          </figcaption>
        </figure>
        <dl className="grid grid-cols-2 gap-x-4 gap-y-1 type-data">
          <dt className="text-ink-soft">Average against your pocket</dt>
          <dd>{signedMs(bar.mean_rel_ms)}</dd>
          <dt className="text-ink-soft">Spread</dt>
          <dd>{bar.spread_ms === null ? "–" : `${String(Math.round(bar.spread_ms))} ms`}</dd>
          <dt className="text-ink-soft">Drift per beat</dt>
          <dd>{signedMs(bar.drift_ms_per_beat)}</dd>
          <dt className="text-ink-soft">Feel</dt>
          <dd>
            {bar.subdivision === null
              ? "–"
              : bar.subdivision === "triplet"
                ? "Triplet"
                : "Straight"}
          </dd>
          <dt className="text-ink-soft">Syllables written / delivered</dt>
          <dd className={cn(bar.syllable_flag && "text-warning")}>
            {bar.written === null ? "–" : String(bar.written)} / {String(bar.delivered)}
          </dd>
          <dt className="text-ink-soft">Breaths inside the bar</dt>
          <dd>{String(bar.mid_bar_breaths)}</dd>
        </dl>
        {unclear.length > 0 && (
          <div className="grid gap-1">
            <h3 className="type-label text-ink">May be unclear to a listener</h3>
            <ul className="type-body text-ink-soft">
              {unclear.map((word) => (
                <li key={word.index}>
                  <span className="underline decoration-dotted">
                    {texts[word.index] ?? `Word ${String(word.index + 1)}`}
                  </span>{" "}
                  ({word.clarity_flags.map((flag) => flag.replaceAll("_", " ")).join(", ")})
                </li>
              ))}
            </ul>
          </div>
        )}
        <div className="flex gap-2">
          <Button
            onClick={() => {
              onPlay(bar);
            }}
          >
            <Play aria-hidden />
            Play bar
          </Button>
          <Button
            variant="secondary"
            onClick={() => {
              onLoop(bar);
            }}
          >
            <Repeat aria-hidden />
            Loop bar
          </Button>
        </div>
      </div>
    </>
  );
}
