import { z } from "zod";
import { STEM_NAMES, type StemName } from "@barz/shared";
import type { CoreServices } from "../../app.js";
import type { JobContext } from "../../core/jobs/queue.js";

// Mirrors of the audio service's pydantic models (audio/app/stems/models.py and, for the flow
// study, the fields read from audio/app/analysis/*/schemas.py).

const SPLIT_CALL_TIMEOUT_MS = 18 * 60 * 1000;
const MIXDOWN_CALL_TIMEOUT_MS = 4 * 60 * 1000;
const ANALYSIS_CALL_TIMEOUT_MS = 4 * 60 * 1000;

const outputFile = z.strictObject({
  key: z.string(),
  bytes: z.number().int().min(1),
  sha256: z.string().regex(/^[0-9a-f]{64}$/u),
  mime: z.string(),
  ext: z.string(),
});
export type OutputFile = z.infer<typeof outputFile>;

const stemFiles = z.strictObject({ audio: outputFile, peaks: outputFile });

const splitResponse = z.strictObject({
  model: z.string(),
  duration_ms: z.number().int().min(0),
  sample_rate: z.number().int(),
  stems: z.strictObject({ vocals: stemFiles, drums: stemFiles, bass: stemFiles, other: stemFiles }),
});
export type SplitResponse = z.infer<typeof splitResponse>;

const mixdownResponse = z.strictObject({
  output: outputFile,
  duration_ms: z.number().int().min(0),
  gain_db: z.number(),
});

const beatTempoResponse = z.object({
  tempo: z.object({ bpm: z.number().positive() }),
  grid: z.object({ beats_ms: z.array(z.number()) }),
  loudness: z.object({ integrated_lufs: z.number().nullable() }),
});
export type BeatTempoResponse = z.infer<typeof beatTempoResponse>;

const span = z.object({ start_ms: z.number(), end_ms: z.number() });
const vocalSignalResponse = z.object({
  activity: z.array(span),
  nuclei: z.array(z.object({ vowel_onset_ms: z.number() })),
  take_tempo: z.object({ bpm: z.number().positive(), beats_ms: z.array(z.number()) }).nullable(),
});
export type VocalSignalResponse = z.infer<typeof vocalSignalResponse>;

export type StemKeys = Record<StemName, { audio: string; peaks: string }>;

export function newStemKeys(core: CoreServices): StemKeys {
  const pair = () => ({
    audio: core.storage.newKey("stem", "flac"),
    peaks: core.storage.newKey("stem", "json"),
  });
  return { vocals: pair(), drums: pair(), bass: pair(), other: pair() };
}

export function allKeys(keys: StemKeys): string[] {
  return STEM_NAMES.flatMap((name) => [keys[name].audio, keys[name].peaks]);
}

function callOptions(ctx: JobContext, timeoutMs: number) {
  return {
    timeoutMs,
    jobId: ctx.job_id,
    ...(ctx.owner_id === null ? {} : { userId: ctx.owner_id }),
  };
}

export function createStemsAudio(core: CoreServices) {
  return {
    split(inputKey: string, maxSeconds: number, outputs: StemKeys, ctx: JobContext) {
      return core.audio.request(
        "/v1/stems/split",
        { input_key: inputKey, max_duration_s: maxSeconds, outputs },
        splitResponse,
        callOptions(ctx, SPLIT_CALL_TIMEOUT_MS),
      );
    },

    mixdown(inputKeys: string[], outputKey: string, ctx: JobContext) {
      return core.audio.request(
        "/v1/stems/mixdown",
        { input_keys: inputKeys, output_key: outputKey },
        mixdownResponse,
        callOptions(ctx, MIXDOWN_CALL_TIMEOUT_MS),
      );
    },

    beatTempo(analysisId: string, inputKey: string, dataKey: string, ctx: JobContext) {
      return core.audio.request(
        "/v1/analyze/beat",
        {
          analysis_id: analysisId,
          input_key: inputKey,
          outputs: { data: dataKey },
          hints: { bpm: null, downbeat_shift: 0 },
        },
        beatTempoResponse,
        callOptions(ctx, ANALYSIS_CALL_TIMEOUT_MS),
      );
    },

    vocalSignal(analysisId: string, inputKey: string, dataKey: string, ctx: JobContext) {
      return core.audio.request(
        "/v1/analyze/take/signal",
        {
          analysis_id: analysisId,
          input_key: inputKey,
          outputs: { data: dataKey },
          original_lossless: true,
        },
        vocalSignalResponse,
        callOptions(ctx, ANALYSIS_CALL_TIMEOUT_MS),
      );
    },
  };
}

export type StemsAudio = ReturnType<typeof createStemsAudio>;
