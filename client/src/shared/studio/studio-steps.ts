export const STUDIO_MAIN_ID = "studio-main";
export const SONG_ROUTE_PATTERN = "/songs/:songId/*";

export type StudioSegment = "beat" | "write" | "record" | "stems" | "mix" | "release" | "history";

export const STUDIO_STEP_IDS = [
  "idea",
  "beat",
  "write",
  "record",
  "stems",
  "mix",
  "release",
] as const;
export type StudioStepId = (typeof STUDIO_STEP_IDS)[number];

export interface StudioStep {
  readonly id: StudioStepId;
  readonly label: string;
  // The number key; Idea is the brief and has none.
  readonly key: string | null;
  // Where the step lives; null for Idea, which opens the brief sheet.
  readonly segment: StudioSegment | null;
}

export const STUDIO_STEPS: readonly StudioStep[] = [
  { id: "idea", label: "Idea", key: null, segment: null },
  { id: "beat", label: "Beat", key: "1", segment: "beat" },
  { id: "write", label: "Write", key: "2", segment: "write" },
  { id: "record", label: "Record", key: "3", segment: "record" },
  { id: "stems", label: "Stems", key: "4", segment: "stems" },
  { id: "mix", label: "Mix", key: "5", segment: "mix" },
  { id: "release", label: "Release", key: "6", segment: "release" },
];

export type StepState = "done" | "partial" | "working" | "optional" | "todo";

export interface StepStatus {
  readonly state: StepState;
  readonly line: string;
}

export type StepStatuses = Readonly<Record<StudioStepId, StepStatus>>;

export function studioPath(songId: string, segment: StudioSegment): string {
  return `/songs/${encodeURIComponent(songId)}/${segment}`;
}

function songSegments(pathname: string): string[] {
  const parts = pathname.split("/").filter((part) => part !== "");
  return parts[0] === "songs" ? parts.slice(2) : [];
}

// The step the page at `pathname` belongs to; History and unknown pages belong to none.
export function stepAtPath(pathname: string): StudioStepId | null {
  const [segment] = songSegments(pathname);
  switch (segment) {
    case "beat":
    case "write":
    case "record":
    case "stems":
    case "mix":
    case "release":
      return segment;
    default:
      return null;
  }
}

// A step's own page, not a page under it (a take, its analysis, A/B).
export function isStepPage(pathname: string): boolean {
  return stepAtPath(pathname) !== null && songSegments(pathname).length === 1;
}

// The first and last number keys of the steps, for hints that name the range.
export const STEP_KEY_RANGE = ["1", "6"] as const;

// Pages that run their own player: Beat, which plays the beat with its grid; the take pages under Record (a take, its analysis, A/B and
// compare), which audition one or two takes on their own, and Release, which auditions the
// master against the mix.
export function pageHasOwnPlayer(pathname: string): boolean {
  const [segment, child] = songSegments(pathname);
  if (segment === "beat" || segment === "release") return true;
  return segment === "record" && child !== undefined && child !== "new";
}
