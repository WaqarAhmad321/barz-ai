import {
  DELAY_NOTES,
  MACROS,
  MASTER_TARGETS,
  MIX_STYLES,
  PRESET_IDS,
  REORDERABLE_STAGES,
} from "@barz/shared";
import { z } from "zod";

// Mirrors of audio/app/dsp/plan.py and models.py. Plans are stored and sent back exactly as the
// service returned them, so their stages stay open records: the service validates every value.
// The rider, multiband and stage_order came later, so plans stored before them lack them.
const role = z.enum(["main", "double", "adlib"]);
const stageSettings = z.record(z.string(), z.unknown());
const reorderableStage = z.enum(REORDERABLE_STAGES);
export type ReorderableStage = z.infer<typeof reorderableStage>;

export const chainPlan = z.strictObject({
  input: stageSettings,
  hum: stageSettings,
  denoise: stageSettings,
  high_pass: stageSettings,
  plosive: stageSettings,
  breath: stageSettings,
  gate: stageSettings,
  rider: stageSettings.optional(),
  eq_corrective: stageSettings,
  compressor: stageSettings,
  parallel: stageSettings,
  multiband: stageSettings.optional(),
  eq_tone: stageSettings,
  de_ess: stageSettings,
  color: stageSettings,
  saturation: stageSettings,
  double: stageSettings,
  output: stageSettings,
  stage_order: z.array(reorderableStage).optional(),
});
export type ChainPlan = z.infer<typeof chainPlan>;

export const dspAction = z.strictObject({
  code: z.string(),
  measured: z.number().nullable(),
  unit: z.string().nullable(),
  setting: z.string().nullable(),
  value: z.union([z.number(), z.boolean(), z.string()]).nullable(),
});
export type DspAction = z.infer<typeof dspAction>;

const dspSends = z.strictObject({
  reverb_db: z.number().nullable(),
  delay_db: z.number().nullable(),
});

export const dspBuses = z.strictObject({
  vocal_glue: z.number(),
  reverb: z.strictObject({
    type: z.enum(["tight", "room", "hall"]),
    predelay_ms: z.number(),
    size: z.number(),
    damping: z.number(),
    tone_hz: z.number(),
    duck_db: z.number(),
  }),
  delay: z.strictObject({
    note: z.enum(DELAY_NOTES).nullable(),
    ms: z.number(),
    slap_ms: z.number(),
    bpm: z.number().nullable(),
    feedback: z.number(),
    tone_hz: z.number(),
    wide: z.boolean(),
    duck: z.number(),
  }),
});
export type DspBuses = z.infer<typeof dspBuses>;

export const dspMasterPlan = z.strictObject({
  target: z.enum(MASTER_TARGETS),
  target_lufs: z.number(),
  ceiling_dbtp: z.number(),
  tilt_db: z.number(),
  low_db: z.number(),
  air_db: z.number(),
  glue: z.number(),
  width: z.number(),
  mono_bass_hz: z.union([z.literal(80), z.literal(120), z.literal(160)]).nullable(),
  clipper: z.enum(["auto", "on", "off"]),
  output_rate: z.union([z.literal(44_100), z.literal(48_000)]),
});
export type DspMasterPlan = z.infer<typeof dspMasterPlan>;

export const dspVersion = z.looseObject({ dsp_version: z.string().min(1) });

export const presetCatalogue = z.strictObject({
  dsp_version: z.string(),
  styles: z.array(z.enum(MIX_STYLES)),
  presets: z.array(
    z.strictObject({
      id: z.enum(PRESET_IDS),
      name: z.string(),
      description: z.string(),
      kind: z.enum(["style", "track"]),
      macro_defaults: z.record(role, z.record(z.enum(MACROS), z.number().int())),
    }),
  ),
  default_presets: z.record(z.enum(MIX_STYLES), z.record(role, z.enum(PRESET_IDS))),
  macros: z.array(z.enum(MACROS)),
  macro_baseline: z.number().int(),
  style_buses: z.record(z.enum(MIX_STYLES), dspBuses),
  targets: z.array(
    z.strictObject({
      target: z.enum(MASTER_TARGETS),
      target_lufs: z.number(),
      ceiling_dbtp: z.number(),
    }),
  ),
  master: dspMasterPlan,
});
export type PresetCatalogue = z.infer<typeof presetCatalogue>;

// What the auto engineer reads from a take's analysis (audio/app/dsp/auto.py::TakeAnalysis).
export interface DspTakeAnalysis {
  integrated_lufs: number | null;
  active_level_dbfs: number | null;
  noise_floor_dbfs: number | null;
  snr_db: number | null;
  true_peak_dbtp: number | null;
  clipped_sample_ratio: number;
  crest_factor_db: number | null;
  f0_median_hz: number | null;
  f0_p10_hz: number | null;
  hum: { fundamental_hz: 50 | 60; level_dbfs: number } | null;
  sibilance: { ratio_p95_db: number; peak_hz: number } | null;
  plosives: { per_minute: number };
  breaths: { start_ms: number; end_ms: number }[];
  spectrum_third_octave_db: { hz: number; db: number }[];
}

export const trackPlanResponse = z.strictObject({
  kind: z.literal("track"),
  dsp_version: z.string(),
  preset: z.enum(PRESET_IDS),
  plan: chainPlan,
  plan_hash: z.string(),
  sends: dspSends,
  level_offset_lu: z.number(),
  macros: z.record(z.enum(MACROS), z.number().int()),
  actions: z.array(dspAction),
  default_pan: z.number(),
});
export type TrackPlanResponse = z.infer<typeof trackPlanResponse>;

export const masterPlanResponse = z.strictObject({
  kind: z.literal("master"),
  dsp_version: z.string(),
  plan: dspMasterPlan,
  plan_hash: z.string(),
});

export interface TrackPlanRequest {
  kind: "track";
  style: (typeof MIX_STYLES)[number];
  role: z.infer<typeof role>;
  preset: (typeof PRESET_IDS)[number] | null;
  macros: Partial<Record<(typeof MACROS)[number], number>>;
  overrides: Record<string, Record<string, unknown>>;
  bypass: Record<string, boolean>;
  stage_order: ReorderableStage[] | null;
  analysis: DspTakeAnalysis | null;
  slot: { index: number; count: number };
}

const measurements = z.strictObject({
  integrated_lufs: z.number().nullable(),
  short_term_max_lufs: z.number().nullable(),
  lra_lu: z.number().nullable(),
  true_peak_dbtp: z.number().nullable(),
  sample_peak_dbfs: z.number().nullable(),
  plr_db: z.number().nullable(),
  correlation: z.number().nullable(),
  silent: z.boolean(),
});
const vocalMeasurements = measurements.extend({
  noise_floor_dbfs: z.number().nullable(),
  sibilance_ratio_db: z.number().nullable(),
});
const stageReport = z.strictObject({
  stage: z.string(),
  applied: z.boolean(),
  gain_db: z.number().nullable().default(null),
  reduction_avg_db: z.number().nullable().default(null),
  reduction_max_db: z.number().nullable().default(null),
  noise_floor_before_dbfs: z.number().nullable().default(null),
  noise_floor_after_dbfs: z.number().nullable().default(null),
  mode: z.string().nullable().default(null),
});
const outputFile = z.strictObject({ key: z.string(), bytes: z.number().int(), sha256: z.string() });

export const chainResponse = z.strictObject({
  dsp_version: z.string(),
  plan_hash: z.string(),
  variant: z.enum(["processed", "bypass"]),
  sample_rate: z.number().int(),
  channels: z.number().int(),
  start_ms: z.number(),
  duration_ms: z.number(),
  measurements: vocalMeasurements,
  input_measurements: vocalMeasurements,
  input_gain_db: z.number(),
  stage_report: z.array(stageReport),
  actions: z.array(dspAction),
  outputs: z.array(outputFile),
});
export type ChainResponse = z.infer<typeof chainResponse>;

const mixStaging = z.looseObject({ basis: z.string() });

export const mixResponse = z.strictObject({
  dsp_version: z.string(),
  plan_hash: z.string(),
  variant: z.enum(["processed", "bypass"]),
  sample_rate: z.number().int(),
  channels: z.number().int(),
  start_ms: z.number(),
  duration_ms: z.number(),
  measurements,
  playback_gain_db: z.number(),
  beat_gain_db: z.number().nullable(),
  track_gains: z.array(
    z.strictObject({
      track_id: z.string(),
      auto_gain_db: z.number().nullable(),
      effective_gain_db: z.number(),
      over_beat_lu: z.number().nullable(),
      silent: z.boolean(),
    }),
  ),
  delay_time_ms: z.number(),
  delay_synced: z.boolean(),
  staging: mixStaging,
  stage_report: z.array(stageReport),
  outputs: z.array(outputFile),
});
export type MixResponse = z.infer<typeof mixResponse>;

export const masterResponse = z.strictObject({
  dsp_version: z.string(),
  plan_hash: z.string(),
  sample_rate: z.number().int(),
  channels: z.number().int(),
  duration_ms: z.number(),
  measurements,
  master_result: z.strictObject({
    target_lufs: z.number(),
    achieved_lufs: z.number().nullable(),
    target_reached: z.boolean(),
    gain_db: z.number(),
    limiter_peak_reduction_db: z.number(),
    clipper_db: z.number(),
    passes: z.number().int(),
    ceiling_dbtp: z.number(),
    true_peak_dbtp: z.number().nullable(),
  }),
  stage_report: z.array(stageReport),
  mp3: z
    .strictObject({
      true_peak_dbtp: z.number().nullable(),
      trim_db: z.number(),
      encodes: z.number().int(),
    })
    .nullable(),
  outputs: z.array(outputFile),
});
export type MasterResponse = z.infer<typeof masterResponse>;

// A mix plan is built by the server from stored settings and hashed by the service.
export const mixPlanResponse = z.strictObject({
  kind: z.literal("mix"),
  dsp_version: z.string(),
  plan: z.record(z.string(), z.unknown()),
  plan_hash: z.string(),
});
