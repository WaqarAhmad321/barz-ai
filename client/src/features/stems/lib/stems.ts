import {
  UPLOAD_LIMITS,
  type FlowStudy,
  type StemSplit,
  type StemSplitFailureCode,
  type Take,
} from "@barz/shared";
import { toApiError } from "@/shared/api/api-error";
import { messageForError } from "@/shared/api/error-message";

const BYTES_PER_MIB = 1024 * 1024;
// The server's STEMS_MAX_SECONDS default; an over-long upload fails in the job with `too_long`.
export const SPLIT_MAX_MINUTES = 6;
export const SPLIT_MAX_BYTES = UPLOAD_LIMITS.stem.max_bytes;
export const SPLIT_ACCEPT = UPLOAD_LIMITS.stem.extensions.map((ext) => `.${ext}`).join(",");
export const SPLIT_LIMITS_NOTE = `WAV, MP3, FLAC, M4A, OGG or WebM · up to ${String(
  SPLIT_MAX_BYTES / BYTES_PER_MIB,
)} MB and ${String(SPLIT_MAX_MINUTES)} minutes`;

export function isWorking(split: StemSplit): boolean {
  return split.status === "queued" || split.status === "running";
}

export type SplitStage = "queued" | "separating" | "flow";

export const SPLIT_STAGES: readonly { id: SplitStage; label: string }[] = [
  { id: "queued", label: "Waiting for the splitter" },
  { id: "separating", label: "Separating the four stems" },
  { id: "flow", label: "Studying the flow" },
];

// The split job stores the stems before it studies the flow, so stems on a running split mean
// the separation is done.
export function splitStage(split: StemSplit): SplitStage {
  if (split.status === "queued") {
    return "queued";
  }
  return split.stems === null ? "separating" : "flow";
}

const FAILURE_MESSAGES: Readonly<Record<StemSplitFailureCode, string>> = {
  too_long: `That song is longer than ${String(SPLIT_MAX_MINUTES)} minutes. Trim it and split it again.`,
  duration_out_of_range: "That file is shorter than a second. Pick a longer one.",
  audio_unreadable: "That file couldn't be read as audio. Export it again and try once more.",
  unsupported_audio_format: "That file type can't be split. Use WAV, MP3, FLAC, M4A or OGG.",
  quota_exceeded: "Your storage is full. Delete an old split or take, then try again.",
  split_failed: "The split didn't finish. Try again in a minute.",
};

export function failureMessage(code: StemSplitFailureCode | null): string {
  return FAILURE_MESSAGES[code ?? "split_failed"];
}

const TOO_BIG = `That file is bigger than ${String(SPLIT_MAX_BYTES / BYTES_PER_MIB)} MB.`;

// Problem codes of the stems endpoints, in plain words; anything else uses the server's detail.
const REQUEST_MESSAGES: Readonly<Record<string, string>> = {
  stems_unavailable:
    "Splitting is switched off on this server for now. Your past splits still play.",
  audio_too_long: `That take is longer than ${String(SPLIT_MAX_MINUTES)} minutes, too long to split.`,
  split_in_progress: "One split is already running. Wait for it to finish, then start the next.",
  split_limit_reached: "You have 50 splits, the most you can keep. Delete one to make room.",
  split_not_ready: "That split isn't ready yet.",
  already_converted: "That's already done.",
  take_missing: "The take this split came from is gone, so there's nothing to clean.",
  take_not_ready: "That take is still processing. Split it once it's ready.",
  take_limit: "This song has the most takes it can hold. Delete one first.",
  duplicate_beat: "That instrumental is already in your beat library.",
  quota_exceeded: "Your storage is full. Delete an old split or take, then try again.",
  payload_too_large: TOO_BIG,
  file_too_large: TOO_BIG,
};

export function requestMessage(code: string | undefined): string | null {
  return code === undefined ? null : (REQUEST_MESSAGES[code] ?? null);
}

// A background job (instrumental to beat, clean my take) that ended without its result.
export class JobFailedError extends Error {
  readonly code: string;

  constructor(code: string) {
    super(`The job failed with ${code}.`);
    this.name = "JobFailedError";
    this.code = code;
  }
}

// What a failed stems request or job tells the artist: the stems codes in plain words, else the
// shared wording (network, rate limit, the server's detail).
export function errorMessage(error: unknown): string {
  if (error instanceof JobFailedError) {
    return requestMessage(error.code) ?? "That didn't finish. Try again in a minute.";
  }
  const apiError = toApiError(error);
  return requestMessage(apiError.code) ?? messageForError(apiError);
}

// A running split can't be deleted (409 `split_in_progress`): the files are still being written.
export function deleteErrorMessage(error: unknown): string {
  if (toApiError(error).code === "split_in_progress") {
    return "That split is still running. Delete it once it finishes.";
  }
  return errorMessage(error);
}

// A file the server would refuse by size or type is refused before it uploads.
export function fileProblem(file: { name: string; size: number }): string | null {
  const extension = file.name.split(".").at(-1)?.toLowerCase() ?? "";
  const known: readonly string[] = UPLOAD_LIMITS.stem.extensions;
  if (!known.includes(extension)) {
    return FAILURE_MESSAGES.unsupported_audio_format;
  }
  if (file.size > SPLIT_MAX_BYTES) {
    return TOO_BIG;
  }
  return null;
}

const PRECISE_DIGITS = 1;

// The flow study in plain words, one line per number; null while it has nothing to say.
export function flowLines(flow: FlowStudy | null): { label: string; value: string }[] | null {
  if (flow === null || flow.status === "failed" || flow.bpm === null) {
    return null;
  }
  const lines = [
    {
      label: "Tempo",
      value: `${flow.bpm.toFixed(PRECISE_DIGITS)} BPM, ${
        flow.tempo_source === "drums" ? "from the drums" : "from the vocal (no drums to follow)"
      }`,
    },
  ];
  if (flow.syllables_per_beat !== null) {
    lines.push({
      label: "Density",
      value: `${flow.syllables_per_beat.toFixed(PRECISE_DIGITS)} syllables a beat${
        flow.syllable_count === null ? "" : ` (${String(flow.syllable_count)} in all)`
      }`,
    });
  }
  if (flow.pocket_ms !== null) {
    lines.push({ label: "Pocket", value: pocketWords(flow.pocket_ms) });
  }
  if (flow.tightness_ms !== null) {
    lines.push({
      label: "Tightness",
      value: `syllables land within ${String(flow.tightness_ms)} ms of that pocket`,
    });
  }
  return lines;
}

function pocketWords(pocketMs: number): string {
  if (pocketMs === 0) {
    return "right on the grid";
  }
  const side = pocketMs < 0 ? "ahead of" : "behind";
  return `${String(Math.abs(pocketMs))} ms ${side} the beat`;
}

export function sourceLabel(split: StemSplit, takes: readonly Take[]): string {
  if (split.source.kind === "upload") {
    return "Uploaded song";
  }
  const take = takes.find((candidate) => candidate.id === split.source.take_id);
  return take === undefined ? "A take" : `${take.name} of this song`;
}

const MS_PER_MINUTE = 60_000;
const MINUTES_PER_HOUR = 60;

function ago(fromIso: string, nowMs: number): string {
  const minutes = Math.max(0, Math.floor((nowMs - Date.parse(fromIso)) / MS_PER_MINUTE));
  if (minutes < 1) {
    return "just now";
  }
  if (minutes < MINUTES_PER_HOUR) {
    return `${String(minutes)} min ago`;
  }
  const hours = Math.floor(minutes / MINUTES_PER_HOUR);
  return `${String(hours)} h ago`;
}

// "3 splits · newest 4 min ago · 1 running", or a nudge when there are none.
export function contextLine(splits: readonly StemSplit[], nowMs: number): string {
  const newest = splits[0];
  if (newest === undefined) {
    return "Optional · split a song or one of your takes";
  }
  const parts = [
    `${String(splits.length)} split${splits.length === 1 ? "" : "s"}`,
    `newest ${ago(newest.created_at, nowMs)}`,
  ];
  const running = splits.filter(isWorking).length;
  if (running > 0) {
    parts.push(`${String(running)} running`);
  }
  return parts.join(" · ");
}

// The Stems step's heading in the artist's voice (app-ui.md → Studio v2 → Stems page).
export function stemsHeading(state: { working: boolean; open: boolean }): string {
  if (state.working) {
    return "Stems ban rahe hain.";
  }
  if (state.open) {
    return "Har awaaz alag suno.";
  }
  return "Gaana chaar hisson mein todo.";
}

// The takes worth splitting: ready ones, newest first.
export function splittableTakes(takes: readonly Take[]): Take[] {
  return takes
    .filter((take) => take.status === "ready")
    .toSorted((a, b) => b.created_at.localeCompare(a.created_at));
}
