import type { SongStatus } from "@barz/shared";

export const STATUS_LABELS: Record<SongStatus, { label: string; line: string }> = {
  idea: { label: "Idea", line: "Just the spark: a theme or a few words." },
  writing: { label: "Writing", line: "Working on the bars." },
  recording: { label: "Recording", line: "Laying down takes." },
  mixing: { label: "Mixing", line: "Shaping the sound." },
  finished: { label: "Finished", line: "Done. Saves a version called Finished." },
};
