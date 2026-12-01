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

const span = z.strictObject({ start_ms: z.number(), end_ms: z.number() });
const nucleus = z.strictObject({
  peak_ms: z.number(),
  vowel_onset_ms: z.number(),
  intensity_db: z.number(),
});
const breath = z.strictObject({ start_ms: z.number(), end_ms: z.number(), level_db: z.number() });

// Quality, pitch, bleed and tempo are stored as the service sends them and checked again by the
// shared take-analysis contract when read; here they only need to be objects of the right shape.
export const takeSignalResponse = z.strictObject({
  analysis_id: z.string(),
  analyzer_version: z.string(),
  params_hash: z.string(),
  duration_ms: z.number().int().min(0),
  quality: z.looseObject({ vocal_found: z.boolean(), integrated_lufs: z.number().nullable() }),
  activity: z.array(span),
  nuclei: z.array(nucleus),
  breaths: z.array(breath),
  pitch: z.looseObject({ has_sung_parts: z.boolean() }),
  bleed: z
    .looseObject({
      detected: z.boolean(),
      measured_offset_ms: z.number().nullable(),
      confidence: z.number(),
    })
    .nullable(),
  bleed_skipped_reason: z.literal("no_beat").nullable(),
  take_tempo: z
    .looseObject({
      bpm: z.number(),
      beats_ms: z.array(z.number()),
      downbeats_ms: z.array(z.number()),
    })
    .nullable(),
  data_file: outputFile,
});
export type TakeSignalResponse = z.infer<typeof takeSignalResponse>;

const alignedWord = z.strictObject({
  index: z.number().int(),
  start_ms: z.number().nullable(),
  end_ms: z.number().nullable(),
  confidence: z.number(),
  status: z.enum(["aligned", "low_confidence", "unplaced", "wildcard"]),
  phones: z.array(
    z.strictObject({
      code: z.string(),
      expected_ipa: z.array(z.string()),
      heard_ipa: z.string().nullable(),
      confidence: z.number(),
    }),
  ),
});

export const performedBarOut = z.strictObject({
  bar_ref: z.string(),
  occurrence: z.number().int(),
  start_ms: z.number(),
  end_ms: z.number(),
  words: z.array(alignedWord),
});

export const takeAlignResponse = z.strictObject({
  analysis_id: z.string(),
  analyzer_version: z.string(),
  params_hash: z.string(),
  model: z.strictObject({ name: z.string(), revision: z.string(), variant: z.string() }).nullable(),
  method: z.enum(["ctc", "onset_fallback"]),
  failure_reason: z.enum(["low_coverage", "no_lyrics", "model_error"]).nullable(),
  coverage: z.number(),
  mean_confidence: z.number().nullable(),
  margin_per_frame: z.number().nullable(),
  performed_bars: z.array(performedBarOut),
  unplaced: z.array(z.strictObject({ bar_ref: z.string(), index: z.number().int() })),
  skipped_bar_refs: z.array(z.string()),
  repeated: z.array(z.strictObject({ bar_ref: z.string(), occurrences: z.number().int() })),
});
export type TakeAlignResponse = z.infer<typeof takeAlignResponse>;

export const takeDeliveryResponse = z.strictObject({
  analysis_id: z.string(),
  analyzer_version: z.string(),
  params_hash: z.string(),
  timing_unit: z.enum(["bars", "measures"]),
  grid_source: z.enum(["beat", "estimated_from_take"]).nullable(),
  timing_skipped_reason: z.literal("no_beat").nullable(),
  summary: z.looseObject({
    pocket_ms: z.number().nullable(),
    tightness_ms: z.number().nullable(),
    suggested_nudge_ms: z.number().nullable(),
  }),
  bars: z.array(z.looseObject({ ref: z.string(), bar_class: z.string() })),
  words: z.array(
    z.looseObject({ bar_ref: z.string(), beat_time_ms: z.number(), confidence: z.number() }),
  ),
  pauses: z.array(z.looseObject({ start_ms: z.number() })),
  breath_plan: z.looseObject({ breaths_per_minute: z.number() }),
  pronunciation: z.looseObject({ available: z.boolean() }),
  double_sync: z.looseObject({ available: z.boolean() }).nullable(),
});
export type TakeDeliveryResponse = z.infer<typeof takeDeliveryResponse>;
