import { z } from "zod";

export const PITCH_CLASS_MAX = 11;
export const KEY_MODES = ["major", "minor"] as const;
export const keyMode = z.enum(KEY_MODES).meta({ id: "KeyMode" });
export type KeyMode = z.infer<typeof keyMode>;

export const pitchClass = z
  .number()
  .int()
  .min(0)
  .max(PITCH_CLASS_MAX)
  .meta({ description: "0 = C, 1 = C#/Db, … 11 = B." });

export const musicalKey = z
  .object({ pitch_class: pitchClass, mode: keyMode })
  .meta({ id: "MusicalKey" });
export type MusicalKey = z.infer<typeof musicalKey>;

export const BEAT_BPM_MIN = 40;
export const BEAT_BPM_MAX = 240;
export const beatBpm = z.number().min(BEAT_BPM_MIN).max(BEAT_BPM_MAX);

export const BEAT_DURATION_MAX_MS = 600_000;
export const MEASURES_MAX = 600;

export const peakLevel = z
  .number()
  .nullable()
  .meta({ description: "Null when the signal is silent; never an infinity." });
