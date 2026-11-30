import { z } from "zod";

// Mirrors of the audio service's pydantic models (audio/app/analysis/*/schemas.py); any answer
// that doesn't match is rejected by the audio client as `audio_response_invalid`.

const outputFile = z.strictObject({
  key: z.string(),
  bytes: z.number().int().min(1),
  sha256: z.string().regex(/^[0-9a-f]{64}$/u),
  mime: z.string(),
  ext: z.string(),
});
export type OutputFile = z.infer<typeof outputFile>;

const audioCopy = outputFile.extend({
  sample_rate: z.number().int(),
  channels: z.number().int(),
  bit_depth: z.number().int(),
});

export const ingestResponse = z.strictObject({
  analyzer_version: z.string(),
  duration_ms: z.number().int().min(0),
  frames: z.number().int().min(0),
  sample_rate: z.number().int(),
  channels: z.number().int(),
  original: z.strictObject({
    container: z.string(),
    codec: z.string(),
    sample_rate: z.number().int().min(1),
    channels: z.number().int().min(1),
    bit_depth: z.number().int().min(1).nullable(),
    lossless: z.boolean(),
  }),
  processing: audioCopy,
  sync: audioCopy.nullable(),
  stream: outputFile,
  peaks: outputFile,
  warnings: z.array(z.string()),
});
export type IngestResponse = z.infer<typeof ingestResponse>;

const keyRef = z.strictObject({
  pitch_class: z.number().int().min(0).max(11),
  mode: z.enum(["major", "minor"]),
  name: z.string(),
  camelot: z.string(),
});

export const beatAnalysisResponse = z.strictObject({
  analysis_id: z.string(),
  analyzer_version: z.string(),
  params_hash: z.string(),
  duration_ms: z.number().int().min(0),
  tempo: z.strictObject({
    bpm: z.number(),
    confidence: z.number(),
    candidates: z.array(z.strictObject({ bpm: z.number(), score: z.number() })),
    source: z.enum(["detected", "hint"]),
  }),
  grid: z.strictObject({
    beats_ms: z.array(z.number()),
    downbeats_ms: z.array(z.number()),
    measure_count: z.number().int(),
    pickup_beats: z.number().int(),
    beat_period_ms: z.number(),
    constant_tempo: z.boolean(),
    drift_ms: z.number(),
    downbeat_confidence: z.number(),
    downbeat_shift: z.number().int(),
  }),
  key: keyRef.extend({ confidence: z.number(), runner_up: keyRef }),
  loudness: z.strictObject({
    integrated_lufs: z.number().nullable(),
    true_peak_dbtp: z.number(),
    sample_peak_dbfs: z.number(),
    lra_lu: z.number().nullable(),
  }),
  energy: z.strictObject({ per_measure: z.array(z.number()), mean: z.number() }),
  vocal_band_density: z.array(z.number()),
  sections: z.array(
    z.strictObject({
      start_measure: z.number().int(),
      end_measure: z.number().int(),
      group: z.string(),
      energy_level: z.enum(["low", "mid", "high"]),
      hint: z.enum(["intro", "outro", "possible_hook"]).nullable(),
    }),
  ),
  data_file: outputFile,
});
export type BeatAnalysisResponse = z.infer<typeof beatAnalysisResponse>;
