import { z } from "zod";
import { readStored, writeStored } from "@/shared/storage/device-storage";
import { HEADPHONE_MAX_DB, HEADPHONE_OFF_DB } from "./headphone-mix";

const PRO_KEY = "barz:record-pro";
const BAR_MAX = 1000;

const bar = z.number().int().min(1).max(BAR_MAX);
const headphoneLevel = z.number().min(HEADPHONE_OFF_DB).max(HEADPHONE_MAX_DB);

const proSettings = z.object({
  open: z.boolean().catch(false),
  punch: z
    .object({ from: bar, to: bar, pre_roll: z.number().int().min(0).max(2) })
    .catch({ from: 1, to: 4, pre_roll: 1 }),
  headphones: z
    .object({
      beat_db: headphoneLevel,
      click_db: headphoneLevel,
      voice_db: headphoneLevel,
      reverb: z.number().min(0).max(100),
    })
    .catch({ beat_db: 0, click_db: 0, voice_db: 0, reverb: 0 }),
});
export type ProSettings = z.infer<typeof proSettings>;

const stored = z
  .string()
  .transform((raw, context): unknown => {
    try {
      return JSON.parse(raw);
    } catch {
      context.addIssue({ code: "custom", message: "Not JSON." });
      return z.NEVER;
    }
  })
  .pipe(proSettings);

// The studio controls as this browser last had them. What changes a recording by itself (punch,
// loop, hearing yourself) is not kept: each visit starts with a plain take.
export function loadProSettings(): ProSettings {
  return readStored("local", PRO_KEY, stored) ?? proSettings.parse({});
}

export function saveProSettings(settings: ProSettings): void {
  writeStored("local", PRO_KEY, JSON.stringify(settings));
}
