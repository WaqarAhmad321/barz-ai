import { WRITE_LYRICS_MIN_BARS, type NEXT_STEPS, type SongStatus } from "@barz/shared";

export interface Milestones {
  has_main_take: boolean;
  has_mix: boolean;
  has_master: boolean;
}

export type NextStep = (typeof NEXT_STEPS)[number];

export interface ProgressInput {
  idea_described: boolean;
  bar_count: number;
  has_beat: boolean;
  milestones: Milestones;
  status: SongStatus;
}

const WEIGHT = { idea: 10, lyrics: 35, beat: 10, take: 20, mix: 10, master: 15 } as const;
const TYPICAL_SONG_BARS = 48;
const FULL = 100;

// dashboard FR-DASH-03: one number from what exists for the song, and the first unmet step.
export function computeProgress(input: ProgressInput): {
  progress: number;
  next_step: NextStep | null;
} {
  if (input.status === "finished") {
    return { progress: FULL, next_step: null };
  }
  const { milestones } = input;
  const score =
    (input.idea_described ? WEIGHT.idea : 0) +
    WEIGHT.lyrics * Math.min(input.bar_count / TYPICAL_SONG_BARS, 1) +
    (input.has_beat ? WEIGHT.beat : 0) +
    (milestones.has_main_take ? WEIGHT.take : 0) +
    (milestones.has_mix ? WEIGHT.mix : 0) +
    (milestones.has_master ? WEIGHT.master : 0);
  const steps: [boolean, NextStep][] = [
    [input.idea_described, "describe_idea"],
    [input.bar_count >= WRITE_LYRICS_MIN_BARS, "write_lyrics"],
    [input.has_beat, "pick_beat"],
    [milestones.has_main_take, "record_take"],
    [milestones.has_mix, "mix"],
    [milestones.has_master, "master"],
  ];
  const unmet = steps.find(([met]) => !met);
  return { progress: Math.round(score), next_step: unmet?.[1] ?? "mark_finished" };
}

const ORDER: readonly SongStatus[] = ["idea", "writing", "recording", "mixing", "finished"];

// FR-SONG-03: automatic moves go forward only and never reach finished.
export function automaticStatus(
  current: SongStatus,
  evidence: { has_text: boolean; milestones: Milestones },
): SongStatus {
  const { milestones } = evidence;
  const earned: SongStatus =
    milestones.has_mix || milestones.has_master
      ? "mixing"
      : milestones.has_main_take
        ? "recording"
        : evidence.has_text
          ? "writing"
          : "idea";
  return ORDER.indexOf(earned) > ORDER.indexOf(current) ? earned : current;
}
