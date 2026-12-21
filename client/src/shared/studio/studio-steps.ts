export const STUDIO_TABS = [
  { segment: "write", label: "Write", keys: "mod+1" },
  { segment: "record", label: "Record", keys: "mod+2" },
  { segment: "mix", label: "Mix", keys: "mod+3" },
  { segment: "history", label: "History", keys: "mod+4" },
] as const;

export type StudioTabSegment = (typeof STUDIO_TABS)[number]["segment"];

export const STUDIO_MAIN_ID = "studio-main";
export const SONG_ROUTE_PATTERN = "/songs/:songId/*";

export function studioTabPath(songId: string, segment: StudioTabSegment): string {
  return `/songs/${encodeURIComponent(songId)}/${segment}`;
}
