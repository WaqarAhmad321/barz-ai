interface MeasuredRender {
  readonly measurements: { readonly integrated_lufs: number | null } | null;
}

// The Next button's "Create the mix" (row 5a) runs on this page before a mix exists.
export const CREATE_MIX_ROW = "5a";

export const MIX_HEADING = "Awaaz ko beat mein bithao.";

function lufsText(lufs: number): string {
  return `${lufs < 0 ? "−" : ""}${Math.abs(lufs).toFixed(1)} LUFS`;
}

// The newest full mix's integrated loudness, for the master section.
export function mixLoudnessText(lastMix: MeasuredRender | null): string {
  const lufs = lastMix?.measurements?.integrated_lufs ?? null;
  return lufs === null ? "Not rendered yet" : `Mix ${lufsText(lufs)}`;
}

// "2 vocal tracks · Trap · mixed at −14.2 LUFS", the facts over the heading.
export function mixContextLine({
  tracks,
  style,
  lastMix,
}: {
  readonly tracks: number;
  readonly style: string;
  readonly lastMix: MeasuredRender | null;
}): string {
  const lufs = lastMix?.measurements?.integrated_lufs ?? null;
  return [
    `${String(tracks)} vocal ${tracks === 1 ? "track" : "tracks"}`,
    style,
    lastMix === null ? "not rendered yet" : lufs === null ? "mixed" : `mixed at ${lufsText(lufs)}`,
  ].join(" · ");
}
