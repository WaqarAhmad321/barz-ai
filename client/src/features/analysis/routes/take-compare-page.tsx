import { useQuery } from "@tanstack/react-query";
import { GitCompare, Pause, Play } from "lucide-react";
import { useMemo } from "react";
import { Link, useSearchParams } from "react-router";
import type { TakeAnalysis, TakeComparison } from "@barz/shared";
import { PageTitle } from "@/shared/a11y/page-title";
import { toApiError } from "@/shared/api/api-error";
import { messageForError } from "@/shared/api/error-message";
import { useTransport, useTransportState } from "@/shared/audio/transport-context";
import { TransportProvider } from "@/shared/audio/transport-provider";
import { useStudio } from "@/shared/studio/studio-context";
import { Button } from "@/shared/ui/button";
import { EmptyState } from "@/shared/ui/empty-state";
import { ErrorState } from "@/shared/ui/error-state";
import { LoadingBlock } from "@/shared/ui/loading-block";
import {
  analysedTakeQuery,
  beatGridQuery,
  comparisonQuery,
  takeAnalysisQuery,
} from "../api/analysis-api";
import { useBarPlayback, type PlayableTake } from "../api/use-bar-playback";
import { AnalysisPage } from "../components/analysis-page";
import { Banner } from "../components/banner";
import { classInfo, type PerformedBar } from "../lib/delivery";

type Unit = TakeComparison["units"][number];
type Summary = TakeComparison["summaries"]["a"];

function ms(value: number | null): string {
  return value === null ? "–" : `${String(Math.round(value))} ms`;
}

const SUMMARY_ROWS: readonly { label: string; value: (summary: Summary) => string }[] = [
  { label: "Pocket", value: (summary) => ms(summary.pocket_ms) },
  { label: "Tightness", value: (summary) => ms(summary.tightness_ms) },
  {
    label: "Words in the pocket",
    value: (summary) =>
      summary.on_grid_pct === null ? "–" : `${String(Math.round(summary.on_grid_pct))}%`,
  },
  {
    label: "Syllables a second",
    value: (summary) => (summary.delivered_rate === null ? "–" : summary.delivered_rate.toFixed(1)),
  },
];

function barFor(analysis: TakeAnalysis, unit: Unit): PerformedBar | undefined {
  return unit.ref === null
    ? analysis.bars.find((bar) => bar.measure === unit.measure)
    : analysis.bars.find((bar) => bar.ref === unit.ref && bar.occurrence === unit.occurrence);
}

function cell(side: Unit["a"]): string {
  if (side === null) return "Not performed";
  const info = classInfo(side.bar_class);
  return side.mean_rel_ms === null
    ? info.label
    : `${info.label}, ${String(Math.round(side.mean_rel_ms))} ms`;
}

function UnitTable({
  comparison,
  names,
  entries,
  beatId,
  beats,
}: {
  readonly comparison: TakeComparison;
  readonly names: { readonly a: string; readonly b: string };
  readonly entries: readonly [PlayableTake, PlayableTake];
  readonly beatId: string | null;
  readonly beats: readonly number[];
}) {
  const transport = useTransport();
  const { status } = useTransportState();
  const playback = useBarPlayback(beatId, entries, beats);
  const unitNoun = comparison.basis === "measures" ? "Measure" : "Bar";

  return (
    <section aria-label="By bar" className="grid gap-2">
      <div className="flex items-center justify-between gap-2">
        <h2 className="type-title">
          {unitNoun} by {unitNoun.toLowerCase()}
        </h2>
        {status === "playing" && (
          <Button
            variant="secondary"
            onClick={() => {
              transport.pause();
            }}
          >
            <Pause aria-hidden />
            Pause
          </Button>
        )}
      </div>
      <table className="w-full type-body">
        <caption className="sr-only">
          Delivery of both takes, {unitNoun.toLowerCase()} by {unitNoun.toLowerCase()}
        </caption>
        <thead>
          <tr className="text-left type-label text-ink-soft">
            <th scope="col" className="py-1">
              {unitNoun}
            </th>
            <th scope="col">{names.a}</th>
            <th scope="col">{names.b}</th>
            <th scope="col">Tighter</th>
          </tr>
        </thead>
        <tbody>
          {comparison.units.map((unit) => (
            <tr key={unit.index} className="border-t border-line align-top">
              <th scope="row" className="py-1.5 text-left font-normal">
                {unit.label}
              </th>
              {(
                [
                  ["a", entries[0]],
                  ["b", entries[1]],
                ] as const
              ).map(([side, entry]) => {
                const bar = barFor(entry.analysis, unit);
                return (
                  <td key={side} className="py-1.5">
                    <div className="grid gap-1">
                      <span>{cell(unit[side])}</span>
                      {bar !== undefined && (
                        <Button
                          size="dense"
                          variant="ghost"
                          className="justify-self-start"
                          disabled={!playback.ready}
                          aria-label={`Play ${unit.label} from ${names[side]}`}
                          onClick={() => {
                            playback.play(entry.take.id, bar);
                          }}
                        >
                          <Play aria-hidden />
                          Play
                        </Button>
                      )}
                    </div>
                  </td>
                );
              })}
              <td className="py-1.5">
                {unit.tighter === "tie" ? "About the same" : names[unit.tighter]}
              </td>
            </tr>
          ))}
        </tbody>
      </table>
    </section>
  );
}

function Comparison({ takeId, withId }: { readonly takeId: string; readonly withId: string }) {
  const studio = useStudio();
  const comparison = useQuery(comparisonQuery(takeId, withId));
  const takeA = useQuery(analysedTakeQuery(takeId));
  const takeB = useQuery(analysedTakeQuery(withId));
  const stateA = useQuery(takeAnalysisQuery(takeId));
  const stateB = useQuery(takeAnalysisQuery(withId));
  const beatId = takeA.data?.beat_id ?? null;
  const grid = useQuery({ ...beatGridQuery(beatId ?? ""), enabled: beatId !== null });
  const analysisA = stateA.data?.analysis ?? null;
  const analysisB = stateB.data?.analysis ?? null;
  const entries = useMemo((): readonly [PlayableTake, PlayableTake] | null => {
    if (takeA.data === undefined || takeB.data === undefined) return null;
    if (analysisA === null || analysisB === null) return null;
    return [
      { take: takeA.data, analysis: analysisA },
      { take: takeB.data, analysis: analysisB },
    ];
  }, [takeA.data, takeB.data, analysisA, analysisB]);

  const queries = [comparison, takeA, takeB, stateA, stateB];
  const failed = queries.find((query) => query.isError);
  if (failed !== undefined) {
    return (
      <ErrorState
        title="Couldn't compare these takes"
        detail={messageForError(toApiError(failed.error))}
        onRetry={() => {
          for (const query of queries) void query.refetch();
        }}
      />
    );
  }
  if (comparison.data === undefined || entries === null) {
    return <LoadingBlock label="Comparing the takes" />;
  }
  const result = comparison.data;
  const names = { a: entries[0].take.name, b: entries[1].take.name };

  return (
    <>
      <PageTitle parts={["Compare delivery", studio.song.title]} />
      <header className="grid gap-1">
        <h1 className="type-display">Compare delivery</h1>
        <p className="type-body text-ink-soft">
          {names.a} against {names.b}
        </p>
      </header>
      <div className="mt-4 grid gap-6">
        {result.version_warning && (
          <Banner>
            These takes were analysed by different versions of the analyser, so small differences
            may come from that. Re-analyse both to compare like with like.
          </Banner>
        )}
        {result.basis === "summary" && (
          <Banner>
            These takes can't be lined up bar by bar (different lyrics matched or a different beat),
            so only their overall numbers are compared.
          </Banner>
        )}
        <section aria-label="Guidance" className="grid gap-2">
          <h2 className="type-title">What stands out</h2>
          {result.guidance.length === 0 ? (
            <p className="type-body text-ink-soft">
              Neither take is clearly tighter anywhere: they sit about the same.
            </p>
          ) : (
            <ul className="grid gap-1 type-body text-ink">
              {result.guidance.map((line) => (
                <li key={line}>{line}</li>
              ))}
            </ul>
          )}
        </section>
        <section aria-label="Overall" className="grid gap-2">
          <h2 className="type-title">Overall</h2>
          <table className="w-full max-w-xl type-body">
            <caption className="sr-only">Overall numbers of both takes</caption>
            <thead>
              <tr className="text-left type-label text-ink-soft">
                <th scope="col" className="py-1">
                  Number
                </th>
                <th scope="col">{names.a}</th>
                <th scope="col">{names.b}</th>
              </tr>
            </thead>
            <tbody>
              {SUMMARY_ROWS.map((row) => (
                <tr key={row.label} className="border-t border-line">
                  <th scope="row" className="py-1 text-left font-normal text-ink-soft">
                    {row.label}
                  </th>
                  <td className="type-data">{row.value(result.summaries.a)}</td>
                  <td className="type-data">{row.value(result.summaries.b)}</td>
                </tr>
              ))}
            </tbody>
          </table>
        </section>
        {result.units.length > 0 && (
          <UnitTable
            comparison={result}
            names={names}
            entries={entries}
            beatId={beatId}
            beats={grid.data?.analysis?.grid.beats_ms ?? []}
          />
        )}
      </div>
    </>
  );
}

export function TakeComparePage() {
  const studio = useStudio();
  const [params] = useSearchParams();
  const takeId = params.get("a");
  const withId = params.get("b");
  if (takeId === null || withId === null) {
    return (
      <EmptyState
        icon={GitCompare}
        title="Pick two takes to compare"
        description="Tick two takes in the takes list, then choose Compare delivery."
        action={
          <Button asChild>
            <Link to={`/songs/${studio.song_id}/record`}>Go to the takes</Link>
          </Button>
        }
      />
    );
  }
  return (
    <TransportProvider>
      <AnalysisPage>
        <Comparison key={`${takeId}:${withId}`} takeId={takeId} withId={withId} />
      </AnalysisPage>
    </TransportProvider>
  );
}
