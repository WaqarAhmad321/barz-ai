import type { SongSummary } from "@barz/shared";

const RELATIVE = new Intl.RelativeTimeFormat(undefined, { numeric: "auto" });
const UNITS: [Intl.RelativeTimeFormatUnit, number][] = [
  ["day", 86_400_000],
  ["hour", 3_600_000],
  ["minute", 60_000],
];

export function editedAgo(iso: string, now = Date.now()): string {
  const elapsed = new Date(iso).getTime() - now;
  for (const [unit, ms] of UNITS) {
    if (Math.abs(elapsed) >= ms) {
      return `Edited ${RELATIVE.format(Math.round(elapsed / ms), unit)}`;
    }
  }
  return "Edited just now";
}

// FR-DASH-04: open the studio on the tab that fits the next step.
export function studioPathFor(song: Pick<SongSummary, "id" | "next_step">): string {
  const tab =
    song.next_step === "record_take"
      ? "record"
      : song.next_step === "mix" || song.next_step === "master"
        ? "mix"
        : "write";
  return `/songs/${song.id}/${tab}`;
}
