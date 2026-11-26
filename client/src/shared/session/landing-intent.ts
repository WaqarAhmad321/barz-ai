import { z } from "zod";
import { readStored, removeStored, writeStored } from "@/shared/storage/device-storage";

export const LANDING_INTENT_KEY = "barz:landing-intent";
export const LANDING_PARAMS = ["service", "bars", "bpm"] as const;

const MAX_BARS_LINES = 4;
const MAX_BARS_CHARACTERS = 400;
const MIN_BPM = 60;
const MAX_BPM = 200;
const ESCAPED_LINE_BREAK = "\\n";

const landingService = z.enum(["write", "record", "mix"]);
const landingBars = z
  .string()
  .max(MAX_BARS_CHARACTERS)
  .refine((bars) => bars.trim() !== "" && bars.split("\n").length <= MAX_BARS_LINES);
const landingBpm = z.number().int().min(MIN_BPM).max(MAX_BPM);

export const landingIntent = z.object({
  service: landingService.optional(),
  bars: landingBars.optional(),
  bpm: landingBpm.optional(),
});
export type LandingIntent = z.infer<typeof landingIntent>;

const storedLandingIntent = z
  .string()
  .transform((raw, context) => {
    try {
      const parsed: unknown = JSON.parse(raw);
      return parsed;
    } catch {
      context.addIssue({ code: "custom", message: "Not JSON." });
      return z.NEVER;
    }
  })
  .pipe(landingIntent);

function normaliseBars(raw: string): string {
  return raw.replaceAll(ESCAPED_LINE_BREAK, "\n").replaceAll("\r\n", "\n");
}

function parseBpm(raw: string): number | undefined {
  return /^\d{1,3}$/.test(raw) ? Number(raw) : undefined;
}

export function parseLandingIntent(params: URLSearchParams): LandingIntent | null {
  const service = landingService.safeParse(params.get("service"));
  const barsRaw = params.get("bars");
  const bars = landingBars.safeParse(barsRaw === null ? undefined : normaliseBars(barsRaw));
  const bpmRaw = params.get("bpm");
  const bpm = landingBpm.safeParse(bpmRaw === null ? undefined : parseBpm(bpmRaw));
  const intent: LandingIntent = {
    ...(service.success ? { service: service.data } : {}),
    ...(bars.success ? { bars: bars.data } : {}),
    ...(bpm.success ? { bpm: bpm.data } : {}),
  };
  return Object.keys(intent).length === 0 ? null : intent;
}

export function withoutLandingParams(url: URL): string | null {
  if (!LANDING_PARAMS.some((param) => url.searchParams.has(param))) {
    return null;
  }
  const params = new URLSearchParams(url.searchParams);
  for (const param of LANDING_PARAMS) {
    params.delete(param);
  }
  const search = params.toString();
  return `${url.pathname}${search === "" ? "" : `?${search}`}${url.hash}`;
}

export function storeLandingIntent(intent: LandingIntent): void {
  writeStored("session", LANDING_INTENT_KEY, JSON.stringify(intent));
}

export function readLandingIntent(): LandingIntent | null {
  return readStored("session", LANDING_INTENT_KEY, storedLandingIntent);
}

export function clearLandingIntent(): void {
  removeStored("session", LANDING_INTENT_KEY);
}
