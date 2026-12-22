import type { RouteConfig } from "@asteasolutions/zod-to-openapi";
import { z } from "zod";
import { objectId, pageOf, paginationQuery, timestamp } from "./common.js";
import { fileHeaders, jobRef } from "./core.js";
import { BINARY_CONTENT_TYPE, acceptedAt, created, endpoint, noContent, ok } from "./http.js";
import { peakLevel } from "./music.js";
import { takeRole } from "./recordings.js";
import { songParams } from "./songs.js";
import { lineText, uniqueArray } from "./text.js";

export const MIX_STYLES = ["clean", "trap", "drill", "boom_bap", "lofi"] as const;
export const mixStyle = z.enum(MIX_STYLES).meta({ id: "MixStyle" });

export const PRESET_IDS = [...MIX_STYLES, "phone_radio", "adlib_hype"] as const;
export const presetId = z.enum(PRESET_IDS).meta({ id: "PresetId" });

export const MACROS = [
  "clean",
  "presence",
  "warmth",
  "air",
  "de_ess",
  "space",
  "punch",
  "thicken",
] as const;
export const macroName = z.enum(MACROS).meta({ id: "Macro" });

export const CHAIN_STAGES = [
  "conform",
  "input",
  "hum",
  "denoise",
  "high_pass",
  "plosive",
  "breath",
  "gate",
  "eq_corrective",
  "compressor",
  "parallel",
  "eq_tone",
  "de_ess",
  "color",
  "saturation",
  "double",
  "output",
] as const;
// Stages a track runs only once its bypass is set to false: the vocal rider (right after the
// gate) and the multiband compressor (after parallel in the default order).
export const OPT_IN_STAGES = ["rider", "multiband"] as const;
export const chainStage = z.enum([...CHAIN_STAGES, ...OPT_IN_STAGES]).meta({ id: "ChainStage" });
export const BYPASSABLE_STAGES = [
  "input",
  "hum",
  "denoise",
  "high_pass",
  "plosive",
  "breath",
  "gate",
  "rider",
  "eq_corrective",
  "compressor",
  "parallel",
  "multiband",
  "eq_tone",
  "de_ess",
  "color",
  "saturation",
  "double",
] as const satisfies readonly z.infer<typeof chainStage>[];
// The stages a track may reorder, in their default order; the rest keep their place.
export const REORDERABLE_STAGES = [
  "eq_corrective",
  "compressor",
  "parallel",
  "multiband",
  "eq_tone",
  "de_ess",
  "color",
  "saturation",
] as const satisfies readonly z.infer<typeof chainStage>[];

export const RENDER_KINDS = ["stem", "mix", "master"] as const;
export const renderKind = z.enum(RENDER_KINDS).meta({ id: "RenderKind" });
export type RenderKind = z.infer<typeof renderKind>;
export const RENDER_VARIANTS = ["processed", "bypass"] as const;
export const RENDER_FORMATS = ["flac24", "wav_f32", "wav24", "mp3_320"] as const;
export const EXPORT_FORMATS = ["wav24", "mp3_320"] as const;
export const RENDER_STATUSES = ["queued", "running", "ready", "failed", "superseded"] as const;
export const RENDER_STAGES = ["stems", "mix", "master", "encode"] as const;
export const MASTER_TARGETS = ["streaming", "loud", "club", "apple", "custom"] as const;
export const DUCK_MODES = ["off", "presence", "full"] as const;
export const REVERB_TYPES = ["tight", "room", "hall"] as const;
export const DELAY_NOTES = ["1/4", "1/8", "1/8d", "1/4t", "1/16", "slap"] as const;
export const MONO_BASS_OPTIONS = ["off", "80", "120", "160"] as const;
export const CLIPPER_MODES = ["auto", "on", "off"] as const;
export const OUTPUT_RATES = [44_100, 48_000] as const;
export const FEEDBACK_STATES = ["none", "generating", "ready", "failed"] as const;
export const AUTO_ACTION_CODES = [
  "input_gain",
  "denoise",
  "denoise_fallback",
  "noisy_room",
  "gate",
  "hum",
  "high_pass",
  "plosive",
  "breath",
  "eq_mud",
  "eq_box",
  "eq_harsh",
  "presence",
  "air",
  "de_ess",
  "dynamics",
  "input_clipped",
  "recorded_too_quiet",
] as const;
export const MIX_PROBLEM_CODES = [
  "noisy_room",
  "input_clipped",
  "recorded_too_quiet",
  "harsh_sibilance",
  "plosives",
  "hum",
  "muddy",
  "harsh_upper_mids",
  "vocal_buried",
  "vocal_too_loud",
  "mono_collapse",
  "heavy_limiting",
  "target_unreachable",
  "over_compressed",
] as const;

export const MIX_TRACKS_MAX = 24;
export const USER_PRESETS_MAX = 50;
export const USER_PRESET_NAME_MAX = 40;
const AUTO_ACTIONS_MAX = 20;
const FEEDBACK_ITEMS_MAX = 30;
const EQ_BANDS_MAX = 3;
const SOLO_MAX = MIX_TRACKS_MAX + 1;
const MACRO_MAX = 100;
const FEEDBACK_TEXT_MAX = 600;
export const MIX_LENGTH_MAX_MS = 600_000;
export const CLIP_MIN_MS = 100;
const MS_PER_MINUTE = 60_000;

interface Bound {
  min: number;
  max: number;
  unit: string;
}

export const CHAIN_BOUNDS = {
  input: { trim_db: { min: -12, max: 12, unit: "dB" } },
  hum: { depth_db: { min: -40, max: 0, unit: "dB" } },
  denoise: { amount: { min: 0, max: 0.9, unit: "" } },
  high_pass: { cutoff_hz: { min: 40, max: 600, unit: "Hz" } },
  plosive: { depth_db: { min: 0, max: 12, unit: "dB" } },
  breath: { depth_db: { min: 0, max: 15, unit: "dB" } },
  gate: {
    threshold_db: { min: -80, max: -20, unit: "dB" },
    ratio: { min: 1, max: 4, unit: ":1" },
  },
  rider: {
    range_db: { min: 0, max: 12, unit: "dB" },
    speed_ms: { min: 50, max: 1000, unit: "ms" },
    target_offset_db: { min: -12, max: 12, unit: "dB" },
  },
  eq_corrective: {
    freq_hz: { min: 100, max: 8000, unit: "Hz" },
    gain_db: { min: -12, max: 0, unit: "dB" },
    q: { min: 0.5, max: 8, unit: "" },
  },
  compressor: {
    peak_threshold_db: { min: -40, max: 0, unit: "dB" },
    peak_ratio: { min: 3, max: 8, unit: ":1" },
    peak_attack_ms: { min: 0.5, max: 5, unit: "ms" },
    peak_release_ms: { min: 30, max: 100, unit: "ms" },
    leveler_threshold_db: { min: -40, max: 0, unit: "dB" },
    leveler_ratio: { min: 1.5, max: 3, unit: ":1" },
    leveler_attack_ms: { min: 10, max: 30, unit: "ms" },
    leveler_release_ms: { min: 100, max: 300, unit: "ms" },
    makeup_db: { min: 0, max: 18, unit: "dB" },
  },
  parallel: {
    threshold_db: { min: -40, max: 0, unit: "dB" },
    blend_db: { min: -40, max: -3, unit: "dB" },
  },
  multiband: {
    low_hz: { min: 80, max: 1000, unit: "Hz" },
    high_hz: { min: 1500, max: 10_000, unit: "Hz" },
    low_threshold_db: { min: -60, max: 0, unit: "dB" },
    mid_threshold_db: { min: -60, max: 0, unit: "dB" },
    high_threshold_db: { min: -60, max: 0, unit: "dB" },
    ratio: { min: 1, max: 10, unit: ":1" },
  },
  eq_tone: {
    warmth_db: { min: -6, max: 6, unit: "dB" },
    warmth_hz: { min: 120, max: 300, unit: "Hz" },
    presence_db: { min: -6, max: 6, unit: "dB" },
    presence_hz: { min: 2000, max: 6000, unit: "Hz" },
    air_db: { min: -6, max: 6, unit: "dB" },
    air_hz: { min: 8000, max: 16_000, unit: "Hz" },
  },
  de_ess: {
    low_hz: { min: 3500, max: 8000, unit: "Hz" },
    high_hz: { min: 6000, max: 12_000, unit: "Hz" },
    threshold_rel_db: { min: -30, max: 0, unit: "dB" },
    ratio: { min: 1, max: 10, unit: ":1" },
    depth_db: { min: 0, max: 14, unit: "dB" },
  },
  color: {
    low_pass_hz: { min: 2000, max: 20_000, unit: "Hz" },
    bit_depth: { min: 6, max: 16, unit: "bit" },
  },
  saturation: {
    drive_db: { min: 0, max: 18, unit: "dB" },
    bias: { min: 0, max: 0.3, unit: "" },
    mix: { min: 0, max: 1, unit: "" },
  },
  double: { amount: { min: 0, max: 1, unit: "" } },
  output: { ceiling_db: { min: -6, max: -0.5, unit: "dB" } },
} as const satisfies Record<string, Record<string, Bound>>;

export const MIX_BOUNDS = {
  beat_gain_trim_db: { min: -24, max: 12, unit: "dB" },
  duck_depth_db: { min: 0, max: 9, unit: "dB" },
  track_gain_trim_db: { min: -60, max: 12, unit: "dB" },
  pan: { min: -100, max: 100, unit: "" },
  nudge_ms: { min: -1000, max: 1000, unit: "ms" },
  send_db: { min: -60, max: 0, unit: "dB" },
  vocal_glue: { min: 0, max: 100, unit: "" },
  reverb_predelay_ms: { min: 0, max: 80, unit: "ms" },
  reverb_size: { min: 0, max: 1, unit: "" },
  reverb_damping: { min: 0, max: 1, unit: "" },
  reverb_duck_db: { min: 0, max: 12, unit: "dB" },
  tone_hz: { min: 3000, max: 12_000, unit: "Hz" },
  delay_ms: { min: 20, max: 1000, unit: "ms" },
  delay_slap_ms: { min: 60, max: 160, unit: "ms" },
  delay_feedback: { min: 0, max: 0.5, unit: "" },
  delay_duck: { min: 0, max: 100, unit: "" },
  master_lufs: { min: -20, max: -7, unit: "LUFS" },
  master_ceiling_dbtp: { min: -3, max: -0.5, unit: "dBTP" },
  master_shelf_db: { min: -3, max: 3, unit: "dB" },
  master_glue: { min: 0, max: 100, unit: "" },
  master_width: { min: -100, max: 50, unit: "" },
} as const satisfies Record<string, Bound>;

function bounded(bound: Bound) {
  return z.number().min(bound.min).max(bound.max);
}

const C = CHAIN_BOUNDS;
const M = MIX_BOUNDS;

export const eqBand = z
  .strictObject({
    freq_hz: bounded(C.eq_corrective.freq_hz),
    gain_db: bounded(C.eq_corrective.gain_db),
    q: bounded(C.eq_corrective.q),
  })
  .meta({ id: "EqBand" });

function clearable<Schema extends z.ZodType>(schema: Schema) {
  return schema.nullable().optional();
}

// A stage's own on/off. Switching on a stage the preset leaves off (gate, hum, breath, colour,
// doubler) needs `enabled: true`; the `bypass` map can only switch a stage off.
const stageSwitch = { enabled: z.boolean() };

const stageParams = {
  input: { trim_db: bounded(C.input.trim_db) },
  hum: { ...stageSwitch, depth_db: bounded(C.hum.depth_db) },
  denoise: { ...stageSwitch, amount: bounded(C.denoise.amount) },
  high_pass: { ...stageSwitch, cutoff_hz: bounded(C.high_pass.cutoff_hz) },
  plosive: { ...stageSwitch, depth_db: bounded(C.plosive.depth_db) },
  breath: { ...stageSwitch, depth_db: bounded(C.breath.depth_db) },
  gate: {
    ...stageSwitch,
    threshold_db: bounded(C.gate.threshold_db),
    ratio: bounded(C.gate.ratio),
  },
  rider: {
    range_db: bounded(C.rider.range_db),
    speed_ms: bounded(C.rider.speed_ms),
    target_offset_db: bounded(C.rider.target_offset_db),
  },
  eq_corrective: { ...stageSwitch, bells: z.array(eqBand).max(EQ_BANDS_MAX) },
  compressor: {
    ...stageSwitch,
    peak_threshold_db: bounded(C.compressor.peak_threshold_db),
    peak_ratio: bounded(C.compressor.peak_ratio),
    peak_attack_ms: bounded(C.compressor.peak_attack_ms),
    peak_release_ms: bounded(C.compressor.peak_release_ms),
    leveler_threshold_db: bounded(C.compressor.leveler_threshold_db),
    leveler_ratio: bounded(C.compressor.leveler_ratio),
    leveler_attack_ms: bounded(C.compressor.leveler_attack_ms),
    leveler_release_ms: bounded(C.compressor.leveler_release_ms),
    makeup_db: bounded(C.compressor.makeup_db),
  },
  parallel: {
    ...stageSwitch,
    threshold_db: bounded(C.parallel.threshold_db),
    blend_db: bounded(C.parallel.blend_db),
  },
  multiband: {
    low_hz: bounded(C.multiband.low_hz),
    high_hz: bounded(C.multiband.high_hz),
    low_threshold_db: bounded(C.multiband.low_threshold_db),
    mid_threshold_db: bounded(C.multiband.mid_threshold_db),
    high_threshold_db: bounded(C.multiband.high_threshold_db),
    ratio: bounded(C.multiband.ratio),
  },
  eq_tone: {
    ...stageSwitch,
    warmth_db: bounded(C.eq_tone.warmth_db),
    warmth_hz: bounded(C.eq_tone.warmth_hz),
    presence_db: bounded(C.eq_tone.presence_db),
    presence_hz: bounded(C.eq_tone.presence_hz),
    air_db: bounded(C.eq_tone.air_db),
    air_hz: bounded(C.eq_tone.air_hz),
  },
  de_ess: {
    ...stageSwitch,
    low_hz: bounded(C.de_ess.low_hz),
    high_hz: bounded(C.de_ess.high_hz),
    threshold_rel_db: bounded(C.de_ess.threshold_rel_db),
    ratio: bounded(C.de_ess.ratio),
    depth_db: bounded(C.de_ess.depth_db),
  },
  color: {
    ...stageSwitch,
    low_pass_hz: z.union([bounded(C.color.low_pass_hz), z.literal("off")]),
    bit_depth: z.union([
      z.number().int().min(C.color.bit_depth.min).max(C.color.bit_depth.max),
      z.literal("off"),
    ]),
  },

  saturation: {
    ...stageSwitch,
    drive_db: bounded(C.saturation.drive_db),
    bias: bounded(C.saturation.bias),
    mix: bounded(C.saturation.mix),
  },
  double: { ...stageSwitch, amount: bounded(C.double.amount) },
  output: { ceiling_db: bounded(C.output.ceiling_db) },
};

export const chainOverrides = z
  .strictObject({
    input: z.strictObject(stageParams.input).partial().optional(),
    hum: z.strictObject(stageParams.hum).partial().optional(),
    denoise: z.strictObject(stageParams.denoise).partial().optional(),
    high_pass: z.strictObject(stageParams.high_pass).partial().optional(),
    plosive: z.strictObject(stageParams.plosive).partial().optional(),
    breath: z.strictObject(stageParams.breath).partial().optional(),
    gate: z.strictObject(stageParams.gate).partial().optional(),
    rider: z.strictObject(stageParams.rider).partial().optional(),
    eq_corrective: z.strictObject(stageParams.eq_corrective).partial().optional(),
    compressor: z.strictObject(stageParams.compressor).partial().optional(),
    parallel: z.strictObject(stageParams.parallel).partial().optional(),
    multiband: z.strictObject(stageParams.multiband).partial().optional(),
    eq_tone: z.strictObject(stageParams.eq_tone).partial().optional(),
    de_ess: z.strictObject(stageParams.de_ess).partial().optional(),
    color: z.strictObject(stageParams.color).partial().optional(),
    saturation: z.strictObject(stageParams.saturation).partial().optional(),
    double: z.strictObject(stageParams.double).partial().optional(),
    output: z.strictObject(stageParams.output).partial().optional(),
  })
  .meta({
    id: "ChainOverrides",
    description: "Stage → parameter → value; overrides win over macros, auto and the preset.",
  });
export type ChainOverrides = z.infer<typeof chainOverrides>;

export const chainOverridesPatch = z
  .strictObject({
    input: z
      .strictObject({ trim_db: clearable(stageParams.input.trim_db) })
      .nullable()
      .optional(),
    hum: z
      .strictObject({
        enabled: clearable(stageSwitch.enabled),
        depth_db: clearable(stageParams.hum.depth_db),
      })
      .nullable()
      .optional(),
    denoise: z
      .strictObject({
        enabled: clearable(stageSwitch.enabled),
        amount: clearable(stageParams.denoise.amount),
      })
      .nullable()
      .optional(),
    high_pass: z
      .strictObject({
        enabled: clearable(stageSwitch.enabled),
        cutoff_hz: clearable(stageParams.high_pass.cutoff_hz),
      })
      .nullable()
      .optional(),
    plosive: z
      .strictObject({
        enabled: clearable(stageSwitch.enabled),
        depth_db: clearable(stageParams.plosive.depth_db),
      })
      .nullable()
      .optional(),
    breath: z
      .strictObject({
        enabled: clearable(stageSwitch.enabled),
        depth_db: clearable(stageParams.breath.depth_db),
      })
      .nullable()
      .optional(),
    gate: z
      .strictObject({
        enabled: clearable(stageSwitch.enabled),
        threshold_db: clearable(stageParams.gate.threshold_db),
        ratio: clearable(stageParams.gate.ratio),
      })
      .nullable()
      .optional(),
    rider: z
      .strictObject({
        range_db: clearable(stageParams.rider.range_db),
        speed_ms: clearable(stageParams.rider.speed_ms),
        target_offset_db: clearable(stageParams.rider.target_offset_db),
      })
      .nullable()
      .optional(),
    eq_corrective: z
      .strictObject({
        enabled: clearable(stageSwitch.enabled),
        bells: clearable(stageParams.eq_corrective.bells),
      })
      .nullable()
      .optional(),
    compressor: z
      .strictObject({
        enabled: clearable(stageSwitch.enabled),
        peak_threshold_db: clearable(stageParams.compressor.peak_threshold_db),
        peak_ratio: clearable(stageParams.compressor.peak_ratio),
        peak_attack_ms: clearable(stageParams.compressor.peak_attack_ms),
        peak_release_ms: clearable(stageParams.compressor.peak_release_ms),
        leveler_threshold_db: clearable(stageParams.compressor.leveler_threshold_db),
        leveler_ratio: clearable(stageParams.compressor.leveler_ratio),
        leveler_attack_ms: clearable(stageParams.compressor.leveler_attack_ms),
        leveler_release_ms: clearable(stageParams.compressor.leveler_release_ms),
        makeup_db: clearable(stageParams.compressor.makeup_db),
      })
      .nullable()
      .optional(),
    parallel: z
      .strictObject({
        enabled: clearable(stageSwitch.enabled),
        threshold_db: clearable(stageParams.parallel.threshold_db),
        blend_db: clearable(stageParams.parallel.blend_db),
      })
      .nullable()
      .optional(),
    multiband: z
      .strictObject({
        low_hz: clearable(stageParams.multiband.low_hz),
        high_hz: clearable(stageParams.multiband.high_hz),
        low_threshold_db: clearable(stageParams.multiband.low_threshold_db),
        mid_threshold_db: clearable(stageParams.multiband.mid_threshold_db),
        high_threshold_db: clearable(stageParams.multiband.high_threshold_db),
        ratio: clearable(stageParams.multiband.ratio),
      })
      .nullable()
      .optional(),
    eq_tone: z
      .strictObject({
        enabled: clearable(stageSwitch.enabled),
        warmth_db: clearable(stageParams.eq_tone.warmth_db),
        warmth_hz: clearable(stageParams.eq_tone.warmth_hz),
        presence_db: clearable(stageParams.eq_tone.presence_db),
        presence_hz: clearable(stageParams.eq_tone.presence_hz),
        air_db: clearable(stageParams.eq_tone.air_db),
        air_hz: clearable(stageParams.eq_tone.air_hz),
      })
      .nullable()
      .optional(),
    de_ess: z
      .strictObject({
        enabled: clearable(stageSwitch.enabled),
        low_hz: clearable(stageParams.de_ess.low_hz),
        high_hz: clearable(stageParams.de_ess.high_hz),
        threshold_rel_db: clearable(stageParams.de_ess.threshold_rel_db),
        ratio: clearable(stageParams.de_ess.ratio),
        depth_db: clearable(stageParams.de_ess.depth_db),
      })
      .nullable()
      .optional(),
    color: z
      .strictObject({
        enabled: clearable(stageSwitch.enabled),
        low_pass_hz: clearable(stageParams.color.low_pass_hz),
        bit_depth: clearable(stageParams.color.bit_depth),
      })
      .nullable()
      .optional(),
    saturation: z
      .strictObject({
        enabled: clearable(stageSwitch.enabled),
        drive_db: clearable(stageParams.saturation.drive_db),
        bias: clearable(stageParams.saturation.bias),
        mix: clearable(stageParams.saturation.mix),
      })
      .nullable()
      .optional(),
    double: z
      .strictObject({
        enabled: clearable(stageSwitch.enabled),
        amount: clearable(stageParams.double.amount),
      })
      .nullable()
      .optional(),
    output: z
      .strictObject({ ceiling_db: clearable(stageParams.output.ceiling_db) })
      .nullable()
      .optional(),
  })
  .meta({
    id: "ChainOverridesPatch",
    description:
      "Merge patch: `null` on a parameter clears that override, `null` on a stage clears all of its overrides.",
  });

const macroValue = z.number().int().min(0).max(MACRO_MAX);
export const macros = z
  .strictObject({
    clean: macroValue,
    presence: macroValue,
    warmth: macroValue,
    air: macroValue,
    de_ess: macroValue,
    space: macroValue,
    punch: macroValue,
    thicken: macroValue,
  })
  .meta({
    id: "Macros",
    description: "0–100; 50 is the preset baseline, except Thicken, which is absolute.",
  });

export const bypassMap = z.partialRecord(z.enum(BYPASSABLE_STAGES), z.boolean()).meta({
  id: "StageBypass",
  description:
    "The output limiter can't be bypassed. `rider` and `multiband` stay bypassed until set to `false`.",
});

export const stageOrder = z
  .array(z.enum(REORDERABLE_STAGES))
  .refine(
    (order) => order.length === REORDERABLE_STAGES.length && new Set(order).size === order.length,
    { error: `List each of ${REORDERABLE_STAGES.join(", ")} exactly once.` },
  )
  .meta({
    id: "StageOrder",
    description:
      "The order of the reorderable stages; the clean-up stages and the rider run before them, the doubler and limiter after.",
  });

const clipEdgeMs = z.number().int().min(0).max(MIX_LENGTH_MAX_MS);

export const clip = z
  .strictObject({ start_ms: clipEdgeMs, end_ms: clipEdgeMs })
  .refine((range) => range.end_ms - range.start_ms >= CLIP_MIN_MS, {
    path: ["end_ms"],
    error: `Must be at least ${CLIP_MIN_MS} ms after start_ms.`,
  })
  .meta({
    id: "Clip",
    description: `A trim of at least ${CLIP_MIN_MS} ms inside the ${MIX_LENGTH_MAX_MS / MS_PER_MINUTE}-minute mix limit, clamped to the take's duration.`,
  });

const sendLevel = bounded(M.send_db).nullable().meta({ description: "`null` follows the preset." });
export const sends = z
  .strictObject({ reverb_db: sendLevel, delay_db: sendLevel })
  .meta({ id: "Sends" });

export const autoAction = z
  .object({
    code: z.enum(AUTO_ACTION_CODES),
    measured: z.number().nullable(),
    unit: z.string(),
    setting: z.string(),
  })
  .meta({ id: "AutoAction" });

export const resolvedStage = z
  .object({ bypass: z.boolean(), params: z.record(z.string(), z.unknown()) })
  .meta({ id: "ResolvedStage" });

export const mixTrack = z
  .object({
    id: objectId,
    take_id: objectId,
    role: takeRole,
    take_missing: z.boolean(),
    preset: presetId.nullable().meta({ description: "`null` follows the song style." }),
    macros,
    overrides: chainOverrides,
    bypass: bypassMap,
    stage_order: stageOrder,
    gain_trim_db: bounded(M.track_gain_trim_db),
    auto_level: z.boolean(),
    pan: bounded(M.pan),
    mute: z.boolean(),
    nudge_ms: bounded(M.nudge_ms),
    clip: clip.nullable(),
    sends,
    auto: z.object({
      analysis_id: objectId.nullable(),
      analyzer_version: z.string().nullable(),
      actions: z.array(autoAction).max(AUTO_ACTIONS_MAX),
      status: z.enum(["ready", "waiting"]),
    }),
    auto_gain_db: z
      .number()
      .nullable()
      .meta({ description: "From the last full mix; null before one." }),
    plan: z
      .partialRecord(chainStage, resolvedStage)
      .meta({ description: "The resolved chain plan." }),
  })
  .meta({ id: "MixTrack" });
export type MixTrack = z.infer<typeof mixTrack>;

export const beatChannel = z
  .object({
    gain_trim_db: bounded(M.beat_gain_trim_db),
    auto_level: z.boolean(),
    mute: z.boolean(),
    duck: z.object({ mode: z.enum(DUCK_MODES), depth_db: bounded(M.duck_depth_db) }),
  })
  .meta({ id: "BeatChannel" });

const toneHz = bounded(M.tone_hz);

export const buses = z
  .object({
    vocal_glue: bounded(M.vocal_glue),
    reverb: z.object({
      type: z.enum(REVERB_TYPES),
      predelay_ms: bounded(M.reverb_predelay_ms),
      size: bounded(M.reverb_size),
      damping: bounded(M.reverb_damping),
      tone_hz: toneHz,
      duck_db: bounded(M.reverb_duck_db).meta({
        description: "How far the vocal bus ducks the reverb return; 0 is off.",
      }),
    }),
    delay: z.object({
      note: z.enum(DELAY_NOTES).nullable().meta({
        description:
          "Synced to the confirmed BPM; `slap` is one short echo at `slap_ms` with feedback held at 0.2 or less; `null` uses `ms`.",
      }),
      ms: bounded(M.delay_ms),
      slap_ms: bounded(M.delay_slap_ms),
      feedback: bounded(M.delay_feedback),
      tone_hz: toneHz,
      wide: z.boolean(),
      duck: bounded(M.delay_duck),
    }),
  })
  .meta({ id: "Buses" });

export const masterSettings = z
  .object({
    target: z.enum(MASTER_TARGETS),
    lufs: bounded(M.master_lufs),
    ceiling_dbtp: bounded(M.master_ceiling_dbtp),
    tilt_db: bounded(M.master_shelf_db),
    low_db: bounded(M.master_shelf_db),
    air_db: bounded(M.master_shelf_db),
    glue: bounded(M.master_glue),
    width: bounded(M.master_width),
    mono_bass_hz: z.enum(MONO_BASS_OPTIONS),
    clipper: z.enum(CLIPPER_MODES),
    output_rate: z.union([z.literal(OUTPUT_RATES[0]), z.literal(OUTPUT_RATES[1])]),
  })
  .meta({ id: "MasterSettings" });

export const mixFeedbackItem = z
  .object({
    group: z.enum(["measured", "done", "suggestion"]),
    code: z.string().max(32),
    text: z.string().max(FEEDBACK_TEXT_MAX),
    before: z.number().nullable(),
    after: z.number().nullable(),
    control: z
      .object({ path: z.string().max(120), value: z.union([z.number(), z.boolean(), z.string()]) })
      .nullable()
      .meta({ description: "A control path and value the artist can apply through a PATCH." }),
  })
  .meta({ id: "MixFeedbackItem" });

export const mixFeedback = z
  .object({
    status: z.enum(FEEDBACK_STATES),
    render_id: objectId.nullable(),
    ai_notes: z.enum(["ok", "unavailable"]).nullable(),
    items: z.array(mixFeedbackItem).max(FEEDBACK_ITEMS_MAX),
    generated_at: timestamp.nullable(),
  })
  .meta({ id: "MixFeedback" });

export const mix = z
  .object({
    id: objectId,
    song_id: objectId,
    revision: z.number().int().min(0),
    style: mixStyle,
    beat_id: objectId.nullable().meta({ description: "Always the song's current beat." }),
    beat: beatChannel,
    tracks: z.array(mixTrack).max(MIX_TRACKS_MAX),
    buses,
    master: masterSettings,
    feedback: mixFeedback,
    created_at: timestamp,
    updated_at: timestamp,
  })
  .meta({
    id: "Mix",
    description:
      'Send `If-Match: "<revision>"` built from `revision` on every change; no `ETag` header is exposed.',
  });
export type Mix = z.infer<typeof mix>;

export const mixCreateRequest = z
  .strictObject({
    take_ids: uniqueArray(objectId, { min: 1, max: MIX_TRACKS_MAX }).optional().meta({
      description:
        "Exactly these takes, in order; otherwise each role's starred ready take, else its newest ready one.",
    }),
  })
  .meta({ id: "MixCreateRequest" });
export type MixCreateRequest = z.infer<typeof mixCreateRequest>;

export const mixPatch = z
  .strictObject({
    style: mixStyle.optional(),
    beat: z
      .strictObject({
        gain_trim_db: beatChannel.shape.gain_trim_db.optional(),
        auto_level: z.boolean().optional(),
        mute: z.boolean().optional(),
        duck: beatChannel.shape.duck.partial().strict().optional(),
      })
      .optional(),
    buses: z
      .strictObject({
        vocal_glue: buses.shape.vocal_glue.optional(),
        reverb: buses.shape.reverb.partial().strict().optional(),
        delay: buses.shape.delay.partial().strict().optional(),
      })
      .optional(),
    master: masterSettings.partial().strict().optional(),
  })
  .meta({ id: "MixPatch", description: "JSON Merge Patch on style, beat, buses and master." });
export type MixPatch = z.infer<typeof mixPatch>;

export const trackCreateRequest = z
  .strictObject({ take_id: objectId })
  .meta({ id: "TrackCreateRequest" });

export const trackPatch = z
  .strictObject({
    take_id: objectId.optional().meta({
      description:
        "Swaps the track to another take of its role. Settings stay; nudge and clip start over.",
    }),
    gain_trim_db: mixTrack.shape.gain_trim_db.optional(),
    auto_level: z.boolean().optional(),
    pan: mixTrack.shape.pan.optional(),
    mute: z.boolean().optional(),
    nudge_ms: mixTrack.shape.nudge_ms.optional(),
    clip: clip.nullable().optional(),
    preset: presetId.nullable().optional(),
    macros: macros.partial().optional(),
    overrides: chainOverridesPatch.optional(),
    bypass: bypassMap.optional(),
    stage_order: stageOrder
      .nullable()
      .optional()
      .meta({ description: "`null` goes back to the default order." }),
    sends: sends.partial().optional(),
  })
  .meta({ id: "TrackPatch", description: "JSON Merge Patch on one track." });
export type TrackPatch = z.infer<typeof trackPatch>;

export const userPresetName = lineText({ min: 1, max: USER_PRESET_NAME_MAX });

export const userPreset = z
  .object({
    id: objectId,
    name: userPresetName,
    preset: presetId.nullable().meta({ description: "`null` follows the song style." }),
    macros: macros.partial(),
    overrides: chainOverrides,
    stage_order: stageOrder,
    created_at: timestamp,
  })
  .meta({
    id: "UserPreset",
    description: "An artist's own preset: a track's preset, macros, overrides and stage order.",
  });
export type UserPreset = z.infer<typeof userPreset>;

export const userPresetList = z
  .object({ items: z.array(userPreset).max(USER_PRESETS_MAX) })
  .meta({ id: "UserPresetList", description: "Newest first." });
export type UserPresetList = z.infer<typeof userPresetList>;

export const userPresetCreateRequest = z
  .strictObject({
    name: userPresetName,
    preset: presetId.nullable(),
    macros: macros.partial().default({}),
    overrides: chainOverrides.default({}),
    stage_order: stageOrder.optional().meta({ description: "Default: the default order." }),
  })
  .meta({ id: "UserPresetCreateRequest" });
export type UserPresetCreateRequest = z.infer<typeof userPresetCreateRequest>;

export const applyUserPresetRequest = z
  .strictObject({ user_preset_id: objectId })
  .meta({ id: "ApplyUserPresetRequest" });

export const userPresetParams = z.object({ user_preset_id: objectId });

export const restoreMixRequest = z
  .strictObject({
    render_id: objectId.meta({ description: "A master whose snapshot to restore." }),
  })
  .meta({ id: "RestoreMixRequest" });

export const renderRange = z
  .strictObject({ start_ms: z.number().int().min(0), end_ms: z.number().int().min(0) })
  .meta({ id: "RenderRange", description: "5–60 s inside the song, else 400 `invalid_range`." });

export const renderRequest = z
  .strictObject({
    kind: renderKind,
    track_id: objectId
      .optional()
      .meta({ description: "Stems only, and required for one: the chain to render." }),
    range: renderRange.nullable().default(null),
    variant: z
      .enum(RENDER_VARIANTS)
      .default("processed")
      .meta({ description: "`bypass` is for stems and mixes; a master is always processed." }),
    solo: uniqueArray(z.union([objectId, z.literal("beat")]), { max: SOLO_MAX })
      .default([])
      .meta({ description: "Distinct track ids and `beat`; masters ignore solo." }),
    format: z
      .enum(EXPORT_FORMATS)
      .optional()
      .meta({ description: "Masters only; default `wav24`." }),
  })
  .superRefine((request, ctx) => {
    if (request.kind === "stem" && request.track_id === undefined) {
      ctx.addIssue({ code: "custom", path: ["track_id"], message: "A stem needs a track." });
    }
    if (request.kind !== "stem" && request.track_id !== undefined) {
      ctx.addIssue({ code: "custom", path: ["track_id"], message: "Only a stem takes a track." });
    }
    if (request.kind === "master" && request.variant === "bypass") {
      ctx.addIssue({
        code: "custom",
        path: ["variant"],
        message: "A master is always processed.",
      });
    }
    if (request.kind === "master" && request.range !== null) {
      ctx.addIssue({
        code: "custom",
        path: ["range"],
        message: "Masters render full length only.",
      });
    }
    if (request.kind !== "master" && request.format !== undefined) {
      ctx.addIssue({ code: "custom", path: ["format"], message: "Only masters take a format." });
    }
  })
  .meta({ id: "RenderRequest" });
export type RenderRequest = z.infer<typeof renderRequest>;

export const loudnessMeasurements = z
  .object({
    integrated_lufs: z.number().nullable(),
    short_term_max_lufs: z.number().nullable(),
    lra_lu: z.number().nullable(),
    true_peak_dbtp: peakLevel,
    sample_peak_dbfs: peakLevel,
    plr_db: z.number().nullable(),
    correlation: z.number().min(-1).max(1).nullable(),
    silent: z.boolean(),
  })
  .meta({ id: "LoudnessMeasurements" });

export const stageReport = z
  .object({
    stage: z.string(),
    applied: z.boolean(),
    mode: z.string().nullable(),
    gain_db: z.number().nullable(),
    reduction_avg_db: z.number().nullable(),
    reduction_max_db: z.number().nullable(),
    noise_floor_before_dbfs: z.number().nullable(),
    noise_floor_after_dbfs: z.number().nullable(),
  })
  .meta({ id: "StageReport" });

export const stemMeasurements = loudnessMeasurements
  .extend({
    noise_floor_dbfs: z.number().nullable(),
    sibilance_ratio_db: z.number().nullable(),
  })
  .meta({ id: "StemMeasurements" });

export const masterResult = z
  .object({
    target_lufs: z.number(),
    ceiling_dbtp: z.number(),
    true_peak_dbtp: peakLevel,
    achieved_lufs: z.number().nullable(),
    target_reached: z.boolean(),
    gain_db: z.number(),
    limiter_peak_reduction_db: z.number(),
    clipper_db: z.number(),
    passes: z.number().int().min(1),
  })
  .meta({ id: "MasterResult" });

export const render = z
  .object({
    id: objectId,
    song_id: objectId,
    kind: renderKind,
    track_id: objectId.nullable(),
    variant: z.enum(RENDER_VARIANTS),
    target: z
      .enum(MASTER_TARGETS)
      .nullable()
      .meta({ description: "Masters: the loudness target it was rendered for; else null." }),
    range: renderRange.nullable(),
    solo: z.array(z.string()),
    format: z.enum(RENDER_FORMATS),
    status: z.enum(RENDER_STATUSES),
    progress: z.number().int().min(0).max(100),
    stage: z.enum(RENDER_STAGES).nullable(),
    stems_done: z.number().int().min(0).nullable(),
    stems_total: z.number().int().min(0).nullable(),
    job_id: objectId.nullable(),
    error: z.object({ code: z.string(), detail: z.string() }).nullable(),
    files: z.object({
      audio: objectId.nullable(),
      listen: objectId.nullable(),
      peaks: objectId.nullable(),
    }),
    sample_rate: z.number().int().nullable(),
    channels: z.number().int().min(1).nullable(),
    duration_ms: z.number().int().min(0).nullable(),
    playback_gain_db: z.number().nullable(),
    measurements: z
      .union([stemMeasurements, loudnessMeasurements])
      .nullable()
      .meta({ description: "A stem's output also carries its noise floor and sibilance ratio." }),
    input_measurements: stemMeasurements.nullable(),
    stage_report: z.array(stageReport).nullable(),
    master_result: masterResult.nullable(),
    dsp_version: z.string(),
    keep: z.boolean(),
    settings_changed: z
      .boolean()
      .meta({ description: "Masters: the current mix's master plan differs." }),
    finished_at: timestamp.nullable(),
    created_at: timestamp,
    updated_at: timestamp,
  })
  .meta({ id: "Render" });
export type Render = z.infer<typeof render>;

export const renderQueued = z.object({ render, job: jobRef }).meta({ id: "RenderQueued" });
export type RenderQueued = z.infer<typeof renderQueued>;

export const renderPage = pageOf(render).meta({ id: "RenderPage" });
export const renderListQuery = paginationQuery.extend({ kind: renderKind.optional() });
export const renderPatch = z
  .strictObject({ keep: z.boolean().optional() })
  .meta({ id: "RenderPatch" });

const describedItem = z.object({ id: z.string(), name: z.string(), description: z.string() });

export const mixPresets = z
  .object({
    presets: z.array(
      describedItem.extend({
        id: presetId,
        kind: z.enum(["style", "track"]),
        macro_defaults: macros,
      }),
    ),
    macros: z.array(describedItem.extend({ id: macroName })),
    targets: z.array(
      z.object({
        id: z.enum(MASTER_TARGETS),
        lufs: z.number().nullable(),
        ceiling_dbtp: z.number().nullable(),
      }),
    ),
    chain_bounds: z.record(
      z.string(),
      z.record(z.string(), z.object({ min: z.number(), max: z.number(), unit: z.string() })),
    ),
    mix_bounds: z.record(
      z.string(),
      z.object({ min: z.number(), max: z.number(), unit: z.string() }),
    ),
  })
  .meta({ id: "MixPresets" });
export type MixPresets = z.infer<typeof mixPresets>;

export const trackParams = z.object({ song_id: objectId, track_id: objectId });
export const renderParams = z.object({ render_id: objectId });

export const ifMatchHeader = z.object({
  "If-Match": z
    .string()
    .regex(/^"\d+"$/)
    .optional()
    .meta({
      description:
        "The body's `revision` the change is based on, quoted; without it the answer is 428.",
      example: '"7"',
    }),
});

export const renderJobPayload = z.strictObject({ render_id: objectId });
export type RenderJobPayload = z.infer<typeof renderJobPayload>;
export const mixFeedbackJobPayload = z.strictObject({ song_id: objectId, render_id: objectId });
export type MixFeedbackJobPayload = z.infer<typeof mixFeedbackJobPayload>;
export const renderSweepJobPayload = z.strictObject({});

const REVISION_NOTES = {
  409: "`revision_conflict` carries `current` with the stored revision.",
  428: "`revision_required`: send `If-Match` with the mix revision.",
};
const revisionConflict = {
  409: { current: z.object({ revision: z.number().int().min(0) }).optional() },
};
const takeMissing = { take_missing_track_ids: z.array(objectId).optional() };

export const mixEndpoints: RouteConfig[] = [
  endpoint({
    module: "mix",
    method: "get",
    path: "/mix/presets",
    operationId: "getMixPresets",
    summary: "Presets, macros, targets and bounds",
    access: "verified",
    success: { 200: ok("The mixer's data.", mixPresets) },
  }),
  endpoint({
    module: "mix",
    method: "get",
    path: "/mix/user-presets",
    operationId: "listUserPresets",
    summary: "My saved presets",
    access: "verified",
    success: { 200: ok("The caller's presets, newest first.", userPresetList) },
  }),
  endpoint({
    module: "mix",
    method: "post",
    path: "/mix/user-presets",
    operationId: "createUserPreset",
    summary: "Save a preset",
    description: `Saves a track's preset, macros, overrides and stage order under a name; up to ${USER_PRESETS_MAX} per artist.`,
    access: "verified",
    body: { kind: "json", schema: userPresetCreateRequest },
    success: { 201: created("The saved preset; `Location` names it.", userPreset) },
    errors: { 409: ["user_preset_limit"] },
  }),
  endpoint({
    module: "mix",
    method: "delete",
    path: "/mix/user-presets/{user_preset_id}",
    operationId: "deleteUserPreset",
    summary: "Delete a saved preset",
    access: "verified",
    params: userPresetParams,
    success: { 204: noContent("The preset is deleted.") },
  }),
  endpoint({
    module: "mix",
    method: "post",
    path: "/songs/{song_id}/mix",
    operationId: "createMix",
    summary: "Create the song's mix",
    description:
      "Holds the song's beat and the chosen takes with auto settings. Pre-warming a stem render per track is best-effort: it stops once the per-user job cap is reached and never fails the request.",
    access: "verified",
    params: songParams,
    body: { kind: "json", schema: mixCreateRequest },
    success: { 201: created("The new mix.", mix) },
    errors: { 409: ["mix_exists", "nothing_to_mix", "take_not_in_song"] },
  }),
  endpoint({
    module: "mix",
    method: "get",
    path: "/songs/{song_id}/mix",
    operationId: "getMix",
    summary: "The mix with resolved plans, auto actions, auto gains and feedback",
    access: "verified",
    params: songParams,
    success: { 200: ok("The mix.", mix) },
  }),
  endpoint({
    module: "mix",
    method: "patch",
    path: "/songs/{song_id}/mix",
    operationId: "updateMix",
    summary: "Update style, beat, buses or master",
    access: "verified",
    params: songParams,
    headers: ifMatchHeader,
    body: { kind: "merge_patch", schema: mixPatch },
    success: { 200: ok("The updated mix.", mix) },
    errors: { 409: ["revision_conflict"], 428: ["revision_required"] },
    problem_extensions: revisionConflict,
    error_notes: REVISION_NOTES,
  }),
  endpoint({
    module: "mix",
    method: "post",
    path: "/songs/{song_id}/mix/tracks",
    operationId: "addMixTrack",
    summary: "Add a take as a track",
    access: "verified",
    params: songParams,
    headers: ifMatchHeader,
    body: { kind: "json", schema: trackCreateRequest },
    success: { 201: created("The mix with the new track; `Location` names the track.", mix) },
    errors: {
      409: ["track_exists", "take_not_in_song", "track_limit", "revision_conflict"],
      428: ["revision_required"],
    },
    problem_extensions: revisionConflict,
    error_notes: REVISION_NOTES,
  }),
  endpoint({
    module: "mix",
    method: "patch",
    path: "/songs/{song_id}/mix/tracks/{track_id}",
    operationId: "updateMixTrack",
    summary: "Update a track",
    access: "verified",
    params: trackParams,
    headers: ifMatchHeader,
    body: { kind: "merge_patch", schema: trackPatch },
    success: { 200: ok("The updated mix.", mix) },
    errors: {
      409: ["revision_conflict", "take_not_in_song", "track_exists"],
      428: ["revision_required"],
    },
    problem_extensions: revisionConflict,
    error_notes: REVISION_NOTES,
  }),
  endpoint({
    module: "mix",
    method: "delete",
    path: "/songs/{song_id}/mix/tracks/{track_id}",
    operationId: "removeMixTrack",
    summary: "Remove a track",
    description: "Idempotent: a missing track answers 204; an unknown song is 404.",
    access: "verified",
    params: trackParams,
    headers: ifMatchHeader,
    success: { 204: noContent("The track is removed.") },
    errors: { 409: ["revision_conflict"], 428: ["revision_required"] },
    problem_extensions: revisionConflict,
    error_notes: REVISION_NOTES,
  }),
  endpoint({
    module: "mix",
    method: "post",
    path: "/songs/{song_id}/mix/tracks/{track_id}/apply-preset",
    operationId: "applyUserPreset",
    summary: "Apply a saved preset to a track",
    description:
      "Sets the track's preset, macros, overrides and stage order to the saved preset's; bypass, levels and sends stay.",
    access: "verified",
    params: trackParams,
    headers: ifMatchHeader,
    body: { kind: "json", schema: applyUserPresetRequest },
    success: { 200: ok("The updated mix.", mix) },
    errors: { 409: ["revision_conflict"], 428: ["revision_required"] },
    problem_extensions: revisionConflict,
    error_notes: REVISION_NOTES,
  }),
  endpoint({
    module: "mix",
    method: "post",
    path: "/songs/{song_id}/mix/tracks/{track_id}/auto",
    operationId: "rerunAutoEngineer",
    summary: "Re-run the auto engineer",
    description:
      "Clears the track's macros and overrides and applies the rules to its latest analysis.",
    access: "verified",
    params: trackParams,
    headers: ifMatchHeader,
    success: { 200: ok("The updated mix.", mix) },
    errors: { 409: ["analysis_not_ready", "revision_conflict"], 428: ["revision_required"] },
    problem_extensions: revisionConflict,
    error_notes: REVISION_NOTES,
  }),
  endpoint({
    module: "mix",
    method: "post",
    path: "/songs/{song_id}/mix/restore",
    operationId: "restoreMix",
    summary: "Restore settings from a master's snapshot",
    access: "verified",
    params: songParams,
    headers: ifMatchHeader,
    body: { kind: "json", schema: restoreMixRequest },
    success: { 200: ok("The restored mix; the revision goes up by one.", mix) },
    errors: { 409: ["revision_conflict", "take_missing"], 428: ["revision_required"] },
    problem_extensions: { 409: { ...revisionConflict[409], ...takeMissing } },
    error_notes: REVISION_NOTES,
  }),
  endpoint({
    module: "mix",
    method: "post",
    path: "/songs/{song_id}/mix/renders",
    operationId: "requestRender",
    summary: "Request a render",
    description:
      "A ready render with the same settings hash answers 200 with no job; otherwise 202 with the queued render. A newer preview supersedes a queued one.",
    access: "verified",
    params: songParams,
    body: { kind: "json", schema: renderRequest },
    success: {
      200: ok("A cache hit.", render),
      202: acceptedAt("The queued render and its job; `Location` names the render.", renderQueued),
    },
    errors: {
      400: ["invalid_range"],
      409: ["nothing_to_mix", "take_not_ready", "take_missing", "mix_too_long"],
      413: ["quota_exceeded"],
      429: ["job_limit_reached"],
    },
    problem_extensions: { 409: takeMissing },
  }),
  endpoint({
    module: "mix",
    method: "get",
    path: "/songs/{song_id}/mix/renders",
    operationId: "listRenders",
    summary: "Renders by kind, newest first",
    access: "verified",
    params: songParams,
    query: renderListQuery,
    success: { 200: ok("A page of renders.", renderPage) },
  }),
  endpoint({
    module: "mix",
    method: "post",
    path: "/songs/{song_id}/mix/feedback",
    operationId: "regenerateMixFeedback",
    summary: "Regenerate engineer feedback",
    access: "verified",
    params: songParams,
    success: { 202: ok("The feedback job.", z.object({ job: jobRef })) },
    errors: { 409: ["no_full_render"], 429: ["job_limit_reached"] },
  }),
  endpoint({
    module: "mix",
    method: "get",
    path: "/renders/{render_id}",
    operationId: "getRender",
    summary: "Render status, progress, measurements and files",
    access: "verified",
    params: renderParams,
    success: { 200: ok("The render.", render) },
  }),
  endpoint({
    module: "mix",
    method: "patch",
    path: "/renders/{render_id}",
    operationId: "updateRender",
    summary: "Keep or release a master",
    access: "verified",
    params: renderParams,
    body: { kind: "merge_patch", schema: renderPatch },
    success: { 200: ok("The render.", render) },
  }),
  endpoint({
    module: "mix",
    method: "delete",
    path: "/renders/{render_id}",
    operationId: "deleteRender",
    summary: "Delete a render and its files",
    description: "Idempotent.",
    access: "verified",
    params: renderParams,
    success: { 204: noContent("The render is deleted.") },
  }),
  endpoint({
    module: "mix",
    method: "get",
    path: "/renders/{render_id}/download",
    operationId: "downloadRender",
    summary: "Download a render as an attachment",
    description:
      "Named `<song title> (Master).wav` or `.mp3`; Range, If-Range and If-None-Match work as on `/files/{file_id}`.",
    access: "verified",
    params: renderParams,
    headers: fileHeaders,
    success: {
      200: {
        description: "The whole file, with `ETag` and `Accept-Ranges: bytes`.",
        content: { [BINARY_CONTENT_TYPE]: { schema: z.string().meta({ format: "binary" }) } },
      },
      206: {
        description: "The requested byte range with `Content-Range`.",
        content: { [BINARY_CONTENT_TYPE]: { schema: z.string().meta({ format: "binary" }) } },
      },
      304: { description: "`If-None-Match` matched the file's ETag." },
    },
    errors: { 409: ["render_not_ready"], 416: ["range_not_satisfiable"] },
  }),
];
