import type { MASTER_TARGETS, Render } from "@barz/shared";

type MasterTarget = (typeof MASTER_TARGETS)[number];
type MasterResult = NonNullable<Render["master_result"]>;
export type ExportFormat = "wav24" | "mp3_320";

export const RELEASE_HEADING = "Sun lo, phir bhej do.";

// The Next button's "Master the song" (row 6b) runs on the Release page.
export const MASTER_ROW = "6b";

// FR-MIX-14: a master within this many LU of its target counts as on target.
const ON_TARGET_LU = 0.5;

export const NAMED_TARGETS = ["streaming", "apple", "loud", "club"] as const;

export const TARGET_WORDS: Readonly<Record<MasterTarget, { label: string; line: string }>> = {
  streaming: { label: "Streaming", line: "As loud as Spotify and YouTube play songs." },
  apple: { label: "Apple Music", line: "A little quieter, with more room for punch." },
  loud: { label: "Loud", line: "Hits harder, for rap that has to cut through." },
  club: { label: "Club", line: "As loud as it goes, for DJs and big speakers." },
  custom: { label: "Custom", line: "Your own level, set on the Mix page." },
};

export const EXPORT_FORMATS: readonly { id: ExportFormat; label: string; extension: string }[] = [
  { id: "wav24", label: "WAV 24-bit", extension: "wav" },
  { id: "mp3_320", label: "MP3 320 kbps", extension: "mp3" },
];

export function signed(value: number): string {
  const rounded = Math.abs(value) < 0.05 ? 0 : value;
  return `${rounded < 0 ? "−" : ""}${Math.abs(rounded).toFixed(1)}`;
}

export function lufsText(lufs: number): string {
  return `${signed(lufs)} LUFS`;
}

function busy(render: Pick<Render, "status">): boolean {
  return render.status === "queued" || render.status === "running";
}

// The newest ready full-length processed mix: the "before" of the master compare.
export function latestFullMix<T extends Pick<Render, "status" | "variant" | "range" | "solo">>(
  mixes: readonly T[],
): T | null {
  return (
    mixes.find(
      (item) =>
        item.status === "ready" &&
        item.variant === "processed" &&
        item.range === null &&
        item.solo.length === 0,
    ) ?? null
  );
}

// The master the artist hears: the ready one made with the current settings, else the newest for
// the chosen target, else the newest. Mastering again with settings used before answers with that
// earlier render, so the newest master isn't always the one just asked for.
export function currentMaster<T extends Pick<Render, "status" | "target" | "settings_changed">>(
  masters: readonly T[],
  target: MasterTarget,
): T | null {
  const ready = masters.filter((item) => item.status === "ready");
  return (
    ready.find((item) => !item.settings_changed) ??
    ready.find((item) => item.target === target) ??
    ready[0] ??
    null
  );
}

// The newest master of this format still rendering, if any.
export function masterInFlight<T extends Pick<Render, "status" | "format">>(
  masters: readonly T[],
  format: ExportFormat,
): T | null {
  const newest = masters.find((item) => item.format === format) ?? null;
  return newest !== null && (busy(newest) || newest.status === "failed") ? newest : null;
}

// A download of this format is ready when a master of it matches the current settings.
export function exportReady<T extends Pick<Render, "status" | "format" | "settings_changed">>(
  masters: readonly T[],
  format: ExportFormat,
): T | null {
  return (
    masters.find(
      (item) => item.format === format && item.status === "ready" && !item.settings_changed,
    ) ?? null
  );
}

export function exportFileName(title: string, format: ExportFormat): string {
  return `${title} (Master).${format === "mp3_320" ? "mp3" : "wav"}`;
}

export interface LoudnessWords {
  readonly loudness: string;
  readonly peak: string;
  readonly verdict: string;
  readonly ok: boolean;
}

// The master's loudness against its target, in plain words (FR-MIX-14).
export function masterLoudnessWords(result: MasterResult): LoudnessWords {
  const target = lufsText(result.target_lufs);
  const ceiling = `${signed(result.ceiling_dbtp)} dBTP`;
  const peakValue = result.true_peak_dbtp;
  const peak =
    peakValue === null
      ? "No peaks: the master is silent."
      : peakValue <= result.ceiling_dbtp
        ? `Peaks at ${signed(peakValue)} dBTP, under the ${ceiling} ceiling, so it won't distort on phones or in the car.`
        : `Peaks at ${signed(peakValue)} dBTP, over the ${ceiling} ceiling. Master it again.`;
  const achieved = result.achieved_lufs;
  if (achieved === null) {
    return {
      loudness: "Silent",
      peak,
      verdict: "The master came out silent. Check that the mix has sound, then master again.",
      ok: false,
    };
  }
  const gap = achieved - result.target_lufs;
  const loudness = lufsText(achieved);
  if (Math.abs(gap) <= ON_TARGET_LU) {
    return { loudness, peak, verdict: `On target: ${loudness} against ${target}.`, ok: true };
  }
  if (gap < 0) {
    return {
      loudness,
      peak,
      verdict: `${Math.abs(gap).toFixed(1)} LU quieter than the ${target} target: the limiter stopped where pushing harder would crush the song.`,
      ok: false,
    };
  }
  return {
    loudness,
    peak,
    verdict: `${gap.toFixed(1)} LU louder than the ${target} target.`,
    ok: false,
  };
}

// "Mixed at −18.3 LUFS · mastered for Streaming · finished", the facts over the heading.
export function releaseContextLine({
  lastMix,
  master,
  finished,
}: {
  readonly lastMix: Pick<Render, "measurements"> | null;
  readonly master: Pick<Render, "target"> | null;
  readonly finished: boolean;
}): string {
  const mixLufs = lastMix?.measurements?.integrated_lufs ?? null;
  const parts = [
    lastMix === null
      ? "Not mixed yet"
      : mixLufs === null
        ? "Mixed"
        : `Mixed at ${lufsText(mixLufs)}`,
    master === null
      ? "not mastered yet"
      : master.target === null
        ? "mastered"
        : `mastered for ${TARGET_WORDS[master.target].label}`,
  ];
  if (finished) parts.push("finished");
  return parts.join(" · ");
}

export interface SummaryFacts {
  readonly title: string;
  readonly artist: string | null;
  readonly bpm: number | null;
  readonly key: string | null;
  readonly length: string | null;
  readonly lufs: number | null;
}

// The share-ready card's rows; a fact the song doesn't have yet is left out.
export function summaryRows(facts: SummaryFacts): readonly (readonly [string, string])[] {
  const rows: (readonly [string, string])[] = [];
  if (facts.artist !== null) rows.push(["Artist", facts.artist]);
  if (facts.bpm !== null) rows.push(["BPM", String(Math.round(facts.bpm))]);
  if (facts.key !== null) rows.push(["Key", facts.key]);
  if (facts.length !== null) rows.push(["Length", facts.length]);
  if (facts.lufs !== null) rows.push(["Loudness", lufsText(facts.lufs)]);
  return rows;
}

// One line to paste into a caption or a message: "Naukri · Waqar · 88 BPM · F minor · 3:12".
export function summaryText(facts: SummaryFacts): string {
  return [
    facts.title,
    ...summaryRows(facts).map(([label, value]) => (label === "BPM" ? `${value} BPM` : value)),
  ].join(" · ");
}
