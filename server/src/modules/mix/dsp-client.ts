import { MACROS, MASTER_TARGETS, MIX_STYLES, PRESET_IDS } from "@barz/shared";
import { z } from "zod";

// Mirrors of audio/app/dsp/plan.py and models.py. Plans are stored and sent back exactly as the
// service returned them, so their stages stay open records: the service validates every value.
const role = z.enum(["main", "double", "adlib"]);
const stageSettings = z.record(z.string(), z.unknown());

export const chainPlan = z.strictObject({
  input: stageSettings,
  hum: stageSettings,
  denoise: stageSettings,
  high_pass: stageSettings,
  plosive: stageSettings,
  breath: stageSettings,
  gate: stageSettings,
  eq_corrective: stageSettings,
  compressor: stageSettings,
  parallel: stageSettings,
  eq_tone: stageSettings,
  de_ess: stageSettings,
  color: stageSettings,
  saturation: stageSettings,
  double: stageSettings,
  output: stageSettings,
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
  }),
  delay: z.strictObject({
    note: z.enum(["1/4", "1/8", "1/8d", "1/4t", "1/16"]).nullable(),
    ms: z.number(),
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
  analysis: DspTakeAnalysis | null;
  slot: { index: number; count: number };
}
