import {
  METRIC_CATALOGUE,
  type DeliveryFeedback,
  type Draft,
  type MetricKey,
  type TakeAnalysis,
} from "@barz/shared";
import type { CoreServices } from "../../app.js";

const DIGEST_BARS_MAX = 120;
const DIGEST_BYTES_MAX = 24 * 1024;

export interface DigestTake {
  readonly role: "main" | "double" | "adlib";
  readonly source: "recorded" | "uploaded";
}

// Ai checks it can run before a feedback job is queued; analysis never imports ai.
export type FeedbackGate = (userId: string) => Promise<void>;

const gates = new WeakMap<CoreServices, FeedbackGate>();

export function registerFeedbackGate(core: CoreServices, gate: FeedbackGate): void {
  gates.set(core, gate);
}

export function feedbackGate(core: CoreServices): FeedbackGate | null {
  return gates.get(core) ?? null;
}

const safe = (text: string) => text.replaceAll("<", "‹").replaceAll(">", "›");
const num = (value: number | null, unit: string) =>
  value === null ? "unknown" : `${String(Math.round(value))} ${unit}`;

type Bar = TakeAnalysis["bars"][number];

function hasIssue(bar: Bar): boolean {
  return bar.bar_class !== "in_pocket" || bar.syllable_flag || bar.mid_bar_breaths > 0;
}

function lyricTexts(draft: Draft | null): Map<string, string> {
  return new Map(
    (draft?.sections ?? []).flatMap((section) =>
      section.bars.map((bar) => [bar.id, bar.text] as const),
    ),
  );
}

function metricsUsed(analysis: TakeAnalysis): MetricKey[] {
  const keys: MetricKey[] = [
    "pocket",
    "tightness",
    "bar_class",
    "subdivision",
    "pauses",
    "longest_run",
    "syllables",
    "clarity",
    "take_loudness",
    "noise",
  ];
  if (analysis.pitch.has_sung_parts) keys.push("pitch");
  if (analysis.double_sync !== null) keys.push("double_sync");
  if (analysis.bleed !== null) keys.push("bleed");
  return keys;
}

function barLine(analysis: TakeAnalysis, bar: Bar, lyric: string | undefined): string {
  const unclear = analysis.words.filter(
    (word) =>
      word.bar_ref === bar.ref &&
      word.occurrence === bar.occurrence &&
      word.clarity_flags.length > 0,
  ).length;
  const parts = [
    `ref=${bar.ref} occurrence=${String(bar.occurrence)}`,
    bar.measure === null ? "" : `measure ${String(bar.measure)}`,
    `class ${bar.bar_class}`,
    `average ${num(bar.mean_rel_ms, "ms")} from pocket`,
    `spread ${num(bar.spread_ms, "ms")}`,
    bar.drift_ms_per_beat === null ? "" : `drift ${num(bar.drift_ms_per_beat, "ms per beat")}`,
    bar.subdivision === "triplet" ? "triplet feel" : "",
    `syllables written ${bar.written === null ? "unknown" : String(bar.written)}, delivered ${String(bar.delivered)}`,
    bar.mid_bar_breaths > 0 ? `${String(bar.mid_bar_breaths)} breaths inside the bar` : "",
    unclear > 0 ? `${String(unclear)} unclear words` : "",
    lyric === undefined ? "" : `lyric "${safe(lyric)}"`,
  ];
  return `- ${parts.filter((part) => part !== "").join("; ")}`;
}

// What the AI reads about a take: facts, the catalogue lines for those facts, and up to 120
// bars (the ones with issues first). No audio, file ids or storage keys; at most 24 KB.
export function buildFeedbackDigest(
  analysis: TakeAnalysis,
  take: DigestTake,
  draft: Draft | null,
): string {
  const { summary, breath_plan, quality, pitch, double_sync } = analysis;
  const checks = Object.entries(quality.statuses)
    .filter(([, status]) => status !== "ok")
    .map(([check, status]) => `${check} ${status}`);
  const facts = [
    `Role: ${take.role}. Source: ${take.source}.`,
    `Timing unit: ${analysis.timing_unit}; grid: ${analysis.grid_source ?? "none"}; lyric matching: ${analysis.alignment.method}${analysis.alignment.failure_reason === null ? "" : ` (${analysis.alignment.failure_reason})`}.`,
    `Pocket ${num(summary.pocket_ms, "ms")} (${summary.pocket_label ?? "unknown"}); tightness ${num(summary.tightness_ms, "ms")}; words in pocket ${summary.on_grid_pct === null ? "unknown" : `${String(Math.round(summary.on_grid_pct))}%`}; delivery ${summary.delivered_rate === null ? "unknown" : summary.delivered_rate.toFixed(1)} syllables a second.`,
    `Breaths ${breath_plan.breaths_per_minute.toFixed(1)} a minute; longest run ${breath_plan.longest_run_s.toFixed(1)} s${breath_plan.longest_run_flagged ? " (long)" : ""}.`,
    `Recording checks not ok: ${checks.length === 0 ? "none" : checks.join(", ")}.`,
    pitch.has_sung_parts
      ? `Sung for ${pitch.sung_s.toFixed(1)} s${pitch.in_key_pct === null ? "" : `, ${String(Math.round(pitch.in_key_pct))}% in key`}.`
      : "",
    double_sync?.available === true
      ? `Double sits ${num(double_sync.median_abs_ms, "ms")} from the best main.`
      : "",
  ].filter((line) => line !== "");
  const metrics = metricsUsed(analysis).map(
    (key) =>
      `- ${METRIC_CATALOGUE[key].name}: ${METRIC_CATALOGUE[key].measures} Limits: ${METRIC_CATALOGUE[key].limits}`,
  );
  const lyrics = lyricTexts(draft);
  const ordered =
    analysis.bars.length > DIGEST_BARS_MAX
      ? [...analysis.bars.filter(hasIssue), ...analysis.bars.filter((bar) => !hasIssue(bar))]
      : analysis.bars;
  const head = ["<take>", ...facts, "</take>", "<metrics>", ...metrics, "</metrics>", "<bars>"];
  const lines = [...head];
  let bytes = Buffer.byteLength(head.join("\n"));
  for (const bar of ordered.slice(0, DIGEST_BARS_MAX)) {
    const line = barLine(analysis, bar, lyrics.get(bar.ref));
    bytes += Buffer.byteLength(line) + 1;
    if (bytes > DIGEST_BYTES_MAX - 16) break;
    lines.push(line);
  }
  lines.push("</bars>");
  return lines.join("\n");
}

// Keeps only items that point at a bar the analysis has.
export function keepKnownBars(
  feedback: DeliveryFeedback,
  analysis: TakeAnalysis,
): DeliveryFeedback {
  const known = new Set(analysis.bars.map((bar) => `${bar.ref}:${String(bar.occurrence)}`));
  return {
    ...feedback,
    items: feedback.items.filter((item) => known.has(`${item.bar_ref}:${String(item.occurrence)}`)),
  };
}
