import type { TakeAnalysis, TakeComparison } from "@barz/shared";

const TIGHTER_MIN_MS = 5;
const RUN_MIN_UNITS = 4;
const GUIDANCE_MAX = 20;

type Bar = TakeAnalysis["bars"][number];
type Unit = TakeComparison["units"][number];
type UnitDelivery = NonNullable<Unit["a"]>;

export interface ComparedTake {
  readonly name: string;
  readonly beat_id: string | null;
  readonly analysis: TakeAnalysis;
}

function major(version: string): string {
  return version.split(".")[0] ?? version;
}

function aligned(analysis: TakeAnalysis): boolean {
  return analysis.alignment.method === "ctc" && analysis.timing_unit === "bars";
}

const barKey = (bar: Pick<Bar, "ref" | "occurrence">) => `${bar.ref}:${String(bar.occurrence)}`;

function basisOf(a: ComparedTake, b: ComparedTake): TakeComparison["basis"] {
  if (aligned(a.analysis) && aligned(b.analysis)) {
    const keys = new Set(a.analysis.bars.map(barKey));
    if (b.analysis.bars.some((bar) => keys.has(barKey(bar)))) {
      return "bars";
    }
  }
  const measured = (take: ComparedTake) => take.analysis.bars.some((bar) => bar.measure !== null);
  if (a.beat_id !== null && a.beat_id === b.beat_id && measured(a) && measured(b)) {
    return "measures";
  }
  return "summary";
}

function delivery(analysis: TakeAnalysis, bar: Bar | undefined): UnitDelivery | null {
  if (bar === undefined) {
    return null;
  }
  return {
    bar_class: bar.bar_class,
    mean_rel_ms: bar.mean_rel_ms,
    spread_ms: bar.spread_ms,
    delivered: bar.delivered,
    unclear_words: analysis.words.filter(
      (word) =>
        word.bar_ref === bar.ref &&
        word.occurrence === bar.occurrence &&
        word.clarity_flags.length > 0,
    ).length,
  };
}

// A take is tighter on a unit when its words sit at least 5 ms closer together.
export function tighterOf(a: UnitDelivery | null, b: UnitDelivery | null): Unit["tighter"] {
  if (a === null || b === null || a.spread_ms === null || b.spread_ms === null) {
    return "tie";
  }
  if (Math.abs(a.spread_ms - b.spread_ms) < TIGHTER_MIN_MS) {
    return "tie";
  }
  return a.spread_ms < b.spread_ms ? "a" : "b";
}

function barUnits(a: TakeAnalysis, b: TakeAnalysis): Unit[] {
  const order = [
    ...a.bars,
    ...b.bars.filter((bar) => !a.bars.some((own) => barKey(own) === barKey(bar))),
  ];
  return order.map((bar, index) => {
    const left = delivery(
      a,
      a.bars.find((own) => barKey(own) === barKey(bar)),
    );
    const right = delivery(
      b,
      b.bars.find((own) => barKey(own) === barKey(bar)),
    );
    const label = `Bar ${String(index + 1)}${bar.occurrence > 1 ? ` (time ${String(bar.occurrence)})` : ""}`;
    return {
      index,
      label,
      ref: bar.ref,
      occurrence: bar.occurrence,
      measure: null,
      a: left,
      b: right,
      tighter: tighterOf(left, right),
    };
  });
}

function measureUnits(a: TakeAnalysis, b: TakeAnalysis): Unit[] {
  const measures = [
    ...new Set(
      [...a.bars, ...b.bars].flatMap((bar) => (bar.measure === null ? [] : [bar.measure])),
    ),
  ].sort((x, y) => x - y);
  return measures.map((measure, index) => {
    const left = delivery(
      a,
      a.bars.find((bar) => bar.measure === measure),
    );
    const right = delivery(
      b,
      b.bars.find((bar) => bar.measure === measure),
    );
    return {
      index,
      label: `Measure ${String(measure)}`,
      ref: null,
      occurrence: null,
      measure,
      a: left,
      b: right,
      tighter: tighterOf(left, right),
    };
  });
}

// "Take 3 is tighter on bars 1–8" for every run of 4 or more units one take wins in a row.
function runGuidance(
  units: readonly Unit[],
  names: { a: string; b: string },
  noun: string,
): string[] {
  const lines: string[] = [];
  let start = 0;
  for (let index = 1; index <= units.length; index += 1) {
    const winner = units[start]?.tighter;
    if (index < units.length && units[index]?.tighter === winner) {
      continue;
    }
    const length = index - start;
    if ((winner === "a" || winner === "b") && length >= RUN_MIN_UNITS) {
      lines.push(`${names[winner]} is tighter on ${noun} ${String(start + 1)}–${String(index)}.`);
    }
    start = index;
  }
  return lines;
}

function summaryGuidance(a: ComparedTake, b: ComparedTake): string[] {
  const left = a.analysis.summary.tightness_ms;
  const right = b.analysis.summary.tightness_ms;
  if (left === null || right === null || Math.abs(left - right) < TIGHTER_MIN_MS) {
    return [];
  }
  const [winner, best, other] = left < right ? [a.name, left, right] : [b.name, right, left];
  return [
    `${winner} is tighter overall: words sit ${String(Math.round(best))} ms apart against ${String(Math.round(other))} ms.`,
  ];
}

export function compareTakes(
  a: ComparedTake,
  b: ComparedTake,
): Omit<TakeComparison, "take_id" | "with_take_id"> {
  const basis = basisOf(a, b);
  const units =
    basis === "bars"
      ? barUnits(a.analysis, b.analysis)
      : basis === "measures"
        ? measureUnits(a.analysis, b.analysis)
        : [];
  const names = { a: a.name, b: b.name };
  return {
    basis,
    version_warning: major(a.analysis.analyzer_version) !== major(b.analysis.analyzer_version),
    units,
    summaries: { a: a.analysis.summary, b: b.analysis.summary },
    guidance: [
      ...summaryGuidance(a, b),
      ...runGuidance(units, names, basis === "measures" ? "measures" : "bars"),
    ].slice(0, GUIDANCE_MAX),
  };
}
