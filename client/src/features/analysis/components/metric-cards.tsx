import type { ReactNode } from "react";
import type { TakeAnalysis } from "@barz/shared";
import { Card, CardContent, CardHeader, CardTitle } from "@/shared/ui/card";
import { METRIC_CATALOGUE, type MetricKey } from "@barz/shared";
import { barTitle, lyricsMatched } from "../lib/delivery";

function count(value: number, noun: string): string {
  return `${String(value)} ${noun}${value === 1 ? "" : "s"}`;
}

function ms(value: number | null): string {
  return value === null ? "–" : `${String(Math.round(value))} ms`;
}

function db(value: number | null, unit = "dB"): string {
  return value === null ? "–" : `${value.toFixed(1)} ${unit}`;
}

function MetricCard({
  title,
  metrics,
  sentence,
  children,
}: {
  readonly title: string;
  readonly metrics: readonly MetricKey[];
  readonly sentence: string;
  readonly children?: ReactNode;
}) {
  return (
    <Card>
      <CardHeader>
        <CardTitle>{title}</CardTitle>
      </CardHeader>
      <CardContent className="grid gap-2">
        <p className="type-body text-ink">{sentence}</p>
        {children}
        <details className="type-body text-ink-soft">
          <summary className="cursor-pointer type-label">What this measures</summary>
          <ul className="mt-1 grid gap-1">
            {metrics.map((key) => (
              <li key={key}>
                <span className="text-ink">{METRIC_CATALOGUE[key].name}:</span>{" "}
                {METRIC_CATALOGUE[key].measures}
              </li>
            ))}
          </ul>
        </details>
        <details className="type-body text-ink-soft">
          <summary className="cursor-pointer type-label">Limits</summary>
          <ul className="mt-1 grid gap-1">
            {metrics.map((key) => (
              <li key={key}>
                <span className="text-ink">{METRIC_CATALOGUE[key].name}:</span>{" "}
                {METRIC_CATALOGUE[key].limits}
              </li>
            ))}
          </ul>
        </details>
      </CardContent>
    </Card>
  );
}

function breathSentence(plan: TakeAnalysis["breath_plan"]): string {
  if (plan.breaths_per_minute === 0) {
    return "No breaths were loud enough to pick up, so your longest run can't be measured.";
  }
  const long = plan.longest_run_flagged ? ", which is long" : "";
  return `${plan.breaths_per_minute.toFixed(1)} breaths a minute; your longest run is ${plan.longest_run_s.toFixed(1)} s${long}.`;
}

function syllableSentence(analysis: TakeAnalysis): string {
  if (!lyricsMatched(analysis)) {
    return "Lyrics weren't matched to this take, so there's nothing to compare your syllables with.";
  }
  const flagged = analysis.bars.filter((bar) => bar.syllable_flag).length;
  return flagged === 0
    ? "What you delivered matches what you wrote."
    : `${count(flagged, "bar")} delivered a different number of syllables than written.`;
}

function timingSentence(analysis: TakeAnalysis): string {
  const { summary } = analysis;
  if (summary.pocket_ms === null) {
    return "There's no beat grid to time this take against.";
  }
  const pocket =
    summary.pocket_label === "laid_back"
      ? `You sit laid back, about ${ms(summary.pocket_ms)} behind the grid`
      : summary.pocket_label === "pushing"
        ? `You push ahead, about ${ms(Math.abs(summary.pocket_ms))} in front of the grid`
        : "You sit on the beat";
  const tight =
    summary.on_grid_pct === null
      ? ""
      : `, with ${String(Math.round(summary.on_grid_pct))}% of ${lyricsMatched(analysis) ? "words" : "syllables"} in your pocket`;
  return `${pocket}${tight}.`;
}

export function MetricCards({ analysis }: { readonly analysis: TakeAnalysis }) {
  const { summary, quality, breath_plan, pronunciation, pitch, double_sync } = analysis;
  const toWork = analysis.bars
    .map((bar, index) => ({ bar, index }))
    .filter(({ bar }) => bar.bar_class !== "in_pocket" && bar.bar_class !== "unknown");
  const unclear = analysis.words.filter((word) => word.clarity_flags.length > 0).length;
  const checks = Object.entries(quality.statuses).filter(([, status]) => status !== "ok");

  return (
    <section aria-labelledby="metrics-heading" className="grid gap-3">
      <h2 id="metrics-heading" className="type-title">
        Metrics
      </h2>
      <div className="grid gap-4 md:grid-cols-2 xl:grid-cols-3">
        <MetricCard
          title="Timing"
          metrics={["pocket", "tightness"]}
          sentence={timingSentence(analysis)}
        >
          <dl className="grid grid-cols-2 gap-x-4 type-data">
            <dt className="text-ink-soft">Pocket</dt>
            <dd>{ms(summary.pocket_ms)}</dd>
            <dt className="text-ink-soft">Tightness</dt>
            <dd>{ms(summary.tightness_ms)}</dd>
          </dl>
        </MetricCard>
        <MetricCard
          title="Bars to work on"
          metrics={["bar_class", "subdivision"]}
          sentence={
            toWork.length === 0
              ? "Every timed bar sits in your pocket."
              : `${String(toWork.length)} of ${count(analysis.bars.length, "bar")} drift from your pocket.`
          }
        >
          {toWork.length > 0 && (
            <p className="type-data text-ink-soft">
              {toWork.map(({ bar, index }) => barTitle(bar, index)).join(", ")}
            </p>
          )}
        </MetricCard>
        <MetricCard
          title="Breath plan"
          metrics={["pauses", "longest_run"]}
          sentence={breathSentence(breath_plan)}
        />
        <MetricCard
          title="Syllables"
          metrics={["syllables"]}
          sentence={syllableSentence(analysis)}
        />
        <MetricCard
          title="Clarity flags"
          metrics={["clarity"]}
          sentence={
            pronunciation.available || unclear > 0
              ? unclear === 0
                ? "No words stood out as hard to hear."
                : `${count(unclear, "word")} may be hard for a listener to catch.`
              : "Clarity needs lyrics matched to the take."
          }
        />
        <MetricCard
          title="Recording quality"
          metrics={[
            "take_loudness",
            "clipping",
            "noise",
            "hum",
            "plosives",
            "sibilance",
            "room",
            "bandwidth",
            "bleed",
          ]}
          sentence={
            checks.length === 0
              ? "The recording is clean."
              : `Worth a look: ${checks.map(([check]) => check.replaceAll("_", " ")).join(", ")}.`
          }
        >
          <dl className="grid grid-cols-2 gap-x-4 type-data">
            <dt className="text-ink-soft">Loudness</dt>
            <dd>{db(quality.integrated_lufs, "LUFS")}</dd>
            <dt className="text-ink-soft">True peak</dt>
            <dd>{db(quality.true_peak_dbtp, "dBTP")}</dd>
            <dt className="text-ink-soft">Noise floor</dt>
            <dd>{db(quality.noise_floor_dbfs, "dBFS")}</dd>
            <dt className="text-ink-soft">Signal to noise</dt>
            <dd>{db(quality.snr_db)}</dd>
          </dl>
        </MetricCard>
        {pitch.has_sung_parts && (
          <MetricCard
            title="Pitch"
            metrics={["pitch"]}
            sentence={`${pitch.sung_s.toFixed(1)} s sung${pitch.in_key_pct === null ? "" : `, ${String(Math.round(pitch.in_key_pct))}% in key`}${pitch.range === null ? "" : `, from ${pitch.range.low_name} to ${pitch.range.high_name}`}.`}
          />
        )}
        {double_sync !== null && (
          <MetricCard
            title="Double sync"
            metrics={["double_sync"]}
            sentence={
              double_sync.available && double_sync.median_abs_ms !== null
                ? `The double sits ${ms(double_sync.median_abs_ms)} from the main on a typical word.`
                : "Mark a best main take on the same lyrics to compare this double."
            }
          />
        )}
      </div>
    </section>
  );
}
