import {
  WRITE_LYRICS_MIN_BARS,
  ideaDescribed,
  type Draft,
  type Mix,
  type Render,
  type SongDetail,
  type Take,
} from "@barz/shared";
import { filledBarCount } from "@/shared/studio/draft-bars";
import type { StepStatuses, StudioStepId } from "@/shared/studio/studio-steps";
import { takeSettling } from "@/shared/studio/take-settling";

export type SplitProgress = "none" | "working" | "ready";
export type MasterProgress = "none" | "working" | "ready";

// Whether the song has its mix settings yet, which come before its first render. Unknown away from
// the Mix step, and while the mix loads or fails.
export type MixSetup = "unknown" | "none" | "creating" | "created";

export interface SongProgressInput {
  readonly idea_described: boolean;
  readonly filled_bars: number;
  readonly has_beat: boolean;
  // The linked beat in one line ("100 BPM, Raat Ki Shift"); empty without one.
  readonly beat_line: string;
  // The beat is still being processed or measured, so its tempo isn't known yet.
  readonly beat_settling: boolean;
  readonly has_main_take: boolean;
  // Null while the take list is loading or failed: the rail then judges by `has_main_take` alone.
  readonly take_count: number | null;
  readonly takes_settling: boolean;
  readonly split: SplitProgress;
  readonly stem_count: number;
  readonly mix_setup: MixSetup;
  readonly has_mix: boolean;
  readonly has_master: boolean;
  // A master render of this song is queued or running.
  readonly mastering: boolean;
  readonly finished: boolean;
}

// The song's milestone says whether a main take exists; once the take list has loaded it decides
// instead (a main take that didn't fail, as the server counts), so a take kept in the booth moves
// the rail without reloading the song.
export function hasMainTake(
  milestone: boolean,
  takes: readonly Pick<Take, "role" | "status">[] | null,
): boolean {
  return takes === null
    ? milestone
    : takes.some((take) => take.role === "main" && take.status !== "failed");
}

function beatLine(beat: { readonly title: string; readonly bpm: number | null }): string {
  return beat.bpm === null ? beat.title : `${String(Math.round(beat.bpm))} BPM, ${beat.title}`;
}

type ProgressSong = Pick<SongDetail, "beat" | "milestones" | "status"> & {
  readonly brief: Parameters<typeof ideaDescribed>[0];
};

export function progressInput(
  song: ProgressSong,
  draft: Draft,
  takes: readonly Pick<Take, "role" | "status" | "analysis_status">[] | null,
  split: { readonly progress: SplitProgress; readonly stem_count: number },
  mixSetup: MixSetup,
  master: MasterProgress,
  beatSettling = false,
): SongProgressInput {
  return {
    idea_described: ideaDescribed(song.brief),
    filled_bars: filledBarCount(draft),
    has_beat: song.beat !== null,
    beat_line: song.beat === null ? "" : beatLine(song.beat),
    beat_settling: beatSettling,
    has_main_take: hasMainTake(song.milestones.has_main_take, takes),
    take_count: takes === null ? null : takes.length,
    takes_settling: takes?.some(takeSettling) ?? false,
    split: split.progress,
    stem_count: split.stem_count,
    mix_setup: mixSetup,
    has_mix: song.milestones.has_mix,
    has_master: song.milestones.has_master || master === "ready",
    mastering: master === "working",
    finished: song.status === "finished",
  };
}

// `mix` is null when the song has none, undefined while that isn't known.
export function mixSetup(mix: Pick<Mix, "id"> | null | undefined, creating: boolean): MixSetup {
  if (creating) return "creating";
  if (mix === undefined) return "unknown";
  return mix === null ? "none" : "created";
}

// A master queued or running wins; otherwise any ready master counts.
export function masterProgress(masters: readonly Pick<Render, "status">[]): MasterProgress {
  if (masters.some((item) => item.status === "queued" || item.status === "running")) {
    return "working";
  }
  return masters.some((item) => item.status === "ready") ? "ready" : "none";
}

function plural(count: number, word: string): string {
  return `${String(count)} ${word}${count === 1 ? "" : "s"}`;
}

// app-ui.md → Studio v2 → Progress rail: the dot and line for every step.
export function deriveStepStatuses(input: SongProgressInput): StepStatuses {
  const bars = input.filled_bars;
  const takes = input.take_count ?? 0;
  return {
    idea: input.idea_described
      ? { state: "done", line: "Brief written" }
      : { state: "todo", line: "Add the brief" },
    beat: !input.has_beat
      ? { state: "todo", line: "No beat yet" }
      : input.beat_settling
        ? { state: "working", line: "Finding the tempo" }
        : { state: "done", line: input.beat_line },
    write:
      bars >= WRITE_LYRICS_MIN_BARS
        ? { state: "done", line: plural(bars, "bar") }
        : bars > 0
          ? { state: "partial", line: `${String(bars)} of ${String(WRITE_LYRICS_MIN_BARS)} bars` }
          : { state: "todo", line: "No bars yet" },
    record: input.has_main_take
      ? { state: "done", line: "Main take kept" }
      : takes > 0
        ? { state: "partial", line: `${plural(takes, "take")}, no main yet` }
        : { state: "todo", line: "No takes yet" },
    stems:
      input.split === "ready"
        ? { state: "done", line: plural(input.stem_count, "stem") }
        : input.split === "working"
          ? { state: "working", line: "Splitting" }
          : { state: "optional", line: "Optional" },
    mix: input.has_mix
      ? { state: "done", line: "Mixed" }
      : { state: "todo", line: input.has_main_take ? "Ready to mix" : "Needs a take" },
    release: input.mastering
      ? { state: "working", line: "Mastering" }
      : input.finished
        ? { state: "done", line: "Finished" }
        : input.has_master
          ? { state: "done", line: "Mastered" }
          : { state: "todo", line: input.has_mix ? "Ready to master" : "Not mastered" },
  };
}

export type NextTarget =
  | { readonly kind: "brief" }
  | { readonly kind: "cowriter" }
  | { readonly kind: "step"; readonly step: StudioStepId }
  | { readonly kind: "record_take" }
  | { readonly kind: "focus_page" }
  | { readonly kind: "finish" }
  // Nothing to press: work this row needs is still running.
  | { readonly kind: "wait" };

export interface NextAction {
  readonly row: string;
  readonly label: string;
  readonly short: string;
  readonly target: NextTarget;
}

function isOn(current: StudioStepId | null, step: StudioStepId): boolean {
  return current === step;
}

// Row 5a: on Mix before the song has a mix.
function createMixAction(input: SongProgressInput): NextAction {
  if (input.mix_setup === "creating") {
    return { row: "5a", label: "Creating the mix", short: "Creating", target: { kind: "wait" } };
  }
  return input.takes_settling
    ? { row: "5a", label: "Analysing your takes", short: "Analysing", target: { kind: "wait" } }
    : { row: "5a", label: "Create the mix", short: "Create", target: { kind: "focus_page" } };
}

// app-ui.md → Studio v2 → Next action: the rows in order, the first match wins.
export function decideNextAction(
  input: SongProgressInput,
  current: StudioStepId | null,
): NextAction {
  if (!input.idea_described && input.filled_bars === 0) {
    return { row: "1", label: "Write the brief", short: "Brief", target: { kind: "brief" } };
  }
  // Writing and recording without a beat stay possible: on Write, short lyrics come first, and a
  // main take kept without one means the artist chose to go on.
  const writing = isOn(current, "write") && input.filled_bars < WRITE_LYRICS_MIN_BARS;
  if (!input.has_beat && !input.has_main_take && !writing) {
    return isOn(current, "beat")
      ? { row: "3b", label: "Pick a beat", short: "Beat", target: { kind: "focus_page" } }
      : { row: "3", label: "Next: Beat", short: "Beat", target: { kind: "step", step: "beat" } };
  }
  if (input.filled_bars < WRITE_LYRICS_MIN_BARS) {
    return isOn(current, "write")
      ? {
          row: "2b",
          label: "Write with the co-writer",
          short: "Co-writer",
          target: { kind: "cowriter" },
        }
      : { row: "2", label: "Next: Write", short: "Write", target: { kind: "step", step: "write" } };
  }
  if (!input.has_main_take) {
    return isOn(current, "record")
      ? { row: "4b", label: "Record a take", short: "Record", target: { kind: "record_take" } }
      : {
          row: "4",
          label: "Next: Record",
          short: "Record",
          target: { kind: "step", step: "record" },
        };
  }
  if (!input.has_mix) {
    if (!isOn(current, "mix")) {
      return { row: "5", label: "Next: Mix", short: "Mix", target: { kind: "step", step: "mix" } };
    }
    return input.mix_setup === "none" || input.mix_setup === "creating"
      ? createMixAction(input)
      : { row: "5b", label: "Render the mix", short: "Render", target: { kind: "focus_page" } };
  }
  if (!input.has_master) {
    return isOn(current, "release")
      ? { row: "6b", label: "Master the song", short: "Master", target: { kind: "focus_page" } }
      : {
          row: "6",
          label: "Next: Master",
          short: "Master",
          target: { kind: "step", step: "release" },
        };
  }
  if (!input.finished) {
    return { row: "7", label: "Mark as finished", short: "Finish", target: { kind: "finish" } };
  }
  return {
    row: "8",
    label: "Listen to the master",
    short: "Listen",
    target: { kind: "step", step: "release" },
  };
}
