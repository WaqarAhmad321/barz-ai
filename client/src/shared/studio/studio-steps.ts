export const STUDIO_MAIN_ID = "studio-main";
export const SONG_ROUTE_PATTERN = "/songs/:songId/*";

export type StudioSegment = "write" | "record" | "stems" | "mix" | "history";

export const STUDIO_STEP_IDS = ["idea", "write", "record", "stems", "mix", "release"] as const;
export type StudioStepId = (typeof STUDIO_STEP_IDS)[number];

export interface StudioStep {
  readonly id: StudioStepId;
  readonly label: string;
  // The number key; Idea is the brief and has none.
  readonly key: string | null;
  // Where the step lives; null for Idea, which opens the brief sheet.
  readonly segment: StudioSegment | null;
}

// Release opens Mix, where the master lives, until the Release slice adds its own page.
export const STUDIO_STEPS: readonly StudioStep[] = [
  { id: "idea", label: "Idea", key: null, segment: null },
  { id: "write", label: "Write", key: "1", segment: "write" },
  { id: "record", label: "Record", key: "2", segment: "record" },
  { id: "stems", label: "Stems", key: "3", segment: "stems" },
  { id: "mix", label: "Mix", key: "4", segment: "mix" },
  { id: "release", label: "Release", key: "5", segment: "mix" },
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
    case "write":
    case "record":
    case "stems":
    case "mix":
      return segment;
    default:
      return null;
  }
}

// Pages that run their own transport: Mix until its slice, and the take pages under Record
// (a take, its analysis, A/B and compare), which audition one or two takes on their own.
export function pageHasOwnPlayer(pathname: string): boolean {
  const [segment, child] = songSegments(pathname);
  if (segment === "mix") {
    return true;
  }
  return segment === "record" && child !== undefined && child !== "new";
}
