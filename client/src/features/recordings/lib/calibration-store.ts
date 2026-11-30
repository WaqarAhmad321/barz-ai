import { z } from "zod";
import { readStored, writeStored } from "@/shared/storage/device-storage";

const PREFIX = "barz:calibration";
const STALE_DAYS = 30;
const DAY_MS = 24 * 60 * 60 * 1000;

const savedCalibration = z
  .string()
  .transform((text, ctx): unknown => {
    try {
      return JSON.parse(text);
    } catch {
      ctx.addIssue({ code: "custom", message: "Not JSON." });
      return z.NEVER;
    }
  })
  .pipe(z.object({ latency_ms: z.number().int().min(0).max(1000), measured_at: z.number() }));

export interface CalibrationKey {
  readonly inputId: string;
  readonly outputId: string;
  readonly sampleRate: number;
  readonly browser: string;
}

// A round trip belongs to one input, one output, one sample rate and one browser.
function keyOf(key: CalibrationKey): string {
  return `${PREFIX}:${key.inputId}:${key.outputId}:${String(key.sampleRate)}:${key.browser}`;
}

export function loadCalibration(
  key: CalibrationKey,
): { latency_ms: number; stale: boolean } | null {
  const saved = readStored("local", keyOf(key), savedCalibration);
  return saved === null
    ? null
    : { latency_ms: saved.latency_ms, stale: Date.now() - saved.measured_at > STALE_DAYS * DAY_MS };
}

export function saveCalibration(key: CalibrationKey, latencyMs: number): void {
  writeStored(
    "local",
    keyOf(key),
    JSON.stringify({ latency_ms: latencyMs, measured_at: Date.now() }),
  );
}
