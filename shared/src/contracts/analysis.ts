import type { RouteConfig } from "@asteasolutions/zod-to-openapi";
import { z } from "zod";
import { objectId, timestamp } from "./common.js";
import { jobAccepted, jobRef } from "./core.js";
import { beatParams } from "./beats.js";
import { endpoint, ok } from "./http.js";
import { musicalKey } from "./music.js";
import { takeParams } from "./recordings.js";

export const ANALYSIS_RUN_STATUSES = ["queued", "running", "ready", "failed", "cancelled"] as const;
export const analysisRunStatus = z.enum(ANALYSIS_RUN_STATUSES).meta({ id: "AnalysisRunStatus" });

export const ANALYSIS_STAGES = [
  "waiting_for_beat",
  "signal",
  "align",
  "delivery",
  "analyze",
] as const;
export const analysisStage = z.enum(ANALYSIS_STAGES).meta({ id: "AnalysisStage" });

export const STALE_REASONS = [
  "offset_changed",
  "grid_changed",
  "lyrics_changed",
  "role_changed",
  "beat_changed",
] as const;
export const staleReason = z.enum(STALE_REASONS).meta({ id: "StaleReason" });

export const RERUN_STAGES = ["all", "delivery"] as const;

export const QUALITY_LEVELS = ["ok", "check", "problem"] as const;
export const qualityLevel = z.enum(QUALITY_LEVELS).meta({ id: "QualityLevel" });

export const QUALITY_METRICS = [
  "true_peak",
  "clipping",
  "peak",
  "noise_floor",
  "snr",
  "hum",
  "dc_offset",
  "plosives",
  "sibilance",
  "bandwidth",
  "bleed",
] as const;

export const BAR_CLASSES = [
  "in_pocket",
  "slightly_ahead",
  "slightly_behind",
  "rushed",
  "late",
  "unknown",
] as const;
export const barClass = z.enum(BAR_CLASSES).meta({ id: "BarClass" });

export const WORD_STATUSES = ["aligned", "low_confidence", "unplaced"] as const;
export const WORD_FLAGS = ["unclear_to_aligner", "muffled", "unplaced", "pronunciation"] as const;
export const ALIGNMENT_FAILURE_REASONS = [
  "low_coverage",
  "no_lyrics",
  "role_adlib",
  "model_error",
] as const;
export const POCKET_LABELS = ["on_the_beat", "laid_back", "pushing"] as const;
export const NUDGE_REASONS = ["possible_latency_error", "beat_in_take"] as const;
export const SECTION_HINTS = ["intro", "outro", "possible_hook"] as const;
export const ENERGY_LEVELS = ["low", "mid", "high"] as const;
export const COMPARISON_BASES = ["bars", "measures", "summary"] as const;

export const FEEDBACK_STATUSES = ["none", "queued", "running", "ready", "failed"] as const;
export const FEEDBACK_ITEM_KINDS = [
  "timing",
  "breath",
  "clarity",
  "energy",
  "pronunciation",
] as const;
export const FEEDBACK_SEVERITIES = ["tip", "focus"] as const;
export const FEEDBACK_FAILURE_CODES = [
  "ai_unavailable",
  "ai_budget_exceeded",
  "ai_refused",
  "ai_invalid_output",
  "ai_paused",
] as const;

const TEMPO_CANDIDATES_MAX = 5;
const GRID_BEATS_MAX = 2400;
const GRID_DOWNBEATS_MAX = 600;
const MEASURES_MAX = 600;
const BEAT_SECTIONS_MAX = 40;
const SPECTRUM_BANDS = 31;
const EVENTS_MAX = 1000;
const MODELS_MAX = 5;
const SKIPPED_BARS_MAX = 400;
const REPEATED_BARS_MAX = 100;
const PERFORMED_BARS_MAX = 600;
const WORDS_MAX = 4000;
const PAUSES_MAX = 1000;
const NOTES_MAX = 2000;
const GUIDANCE_MAX = 20;
export const FEEDBACK_SUMMARY_MAX = 400;
export const FEEDBACK_STRENGTHS_MAX = 3;
export const FEEDBACK_ITEMS_MAX = 12;
export const FEEDBACK_ITEM_TEXT_MAX = 240;
export const FEEDBACK_DRILLS_MAX = 3;
const DRAFT_REF_MAX = 36;
const SEMVER = /^\d+\.\d+\.\d+$/;

const ms = z.number();
const ratio = z.number().min(0).max(1);
const percent = z.number().min(0).max(100);
const timeEvent = z.object({ time_ms: ms });

export const analyzerVersion = z
  .string()
  .regex(SEMVER)
  .meta({ description: "Semver of the audio service's analyser." });

const analysisMeta = {
  id: objectId,
  analyzer_version: analyzerVersion,
  models: z.array(z.object({ name: z.string(), revision: z.string() })).max(MODELS_MAX),
  data_file_id: objectId.nullable().meta({
    description: "JSON file with the large arrays (contours, curves), from `/files/{file_id}`.",
  }),
  created_at: timestamp,
  completed_at: timestamp.nullable(),
};

export const beatAnalysis = z
  .object({
    ...analysisMeta,
    tempo: z.object({
      bpm: z.number(),
      confidence: ratio,
      candidates: z.array(z.object({ bpm: z.number(), score: ratio })).max(TEMPO_CANDIDATES_MAX),
    }),
    grid: z.object({
      beats_ms: z.array(ms).max(GRID_BEATS_MAX),
      downbeats_ms: z.array(ms).max(GRID_DOWNBEATS_MAX),
      measure_count: z.number().int().min(0),
      constant_tempo: z.boolean(),
      drift_ms: z.number().min(0),
      downbeat_confidence: ratio,
    }),
    key: musicalKey.extend({
      confidence: ratio,
      runner_up: musicalKey,
      camelot: z.string().regex(/^(1[0-2]|[1-9])[AB]$/),
    }),
    loudness: z.object({
      integrated_lufs: z.number().nullable(),
      true_peak_dbtp: z.number(),
      sample_peak_dbfs: z.number(),
      lra_lu: z.number().min(0),
    }),
    energy: z.object({ per_measure: z.array(ratio).max(MEASURES_MAX), mean: ratio }),
    vocal_band_density: z.array(ratio).max(MEASURES_MAX),
    sections: z
      .array(
        z.object({
          start_measure: z.number().int().min(1),
          end_measure: z.number().int().min(1),
          group: z.string().regex(/^[A-Z]$/),
          energy_level: z.enum(ENERGY_LEVELS),
          hint: z.enum(SECTION_HINTS).nullable(),
        }),
      )
      .max(BEAT_SECTIONS_MAX),
  })
  .meta({ id: "BeatAnalysis" });
export type BeatAnalysis = z.infer<typeof beatAnalysis>;

export const takeQuality = z
  .object({
    integrated_lufs: z.number().nullable(),
    active_level_dbfs: z.number().nullable(),
    level_drift_db: z
      .number()
      .nullable()
      .meta({ description: "Change of the active level from the first to the last third." }),
    sample_peak_dbfs: z.number(),
    true_peak_dbtp: z.number(),
    clipped_sample_ratio: ratio,
    clipping_events: z
      .array(timeEvent.extend({ length_samples: z.number().int().min(3) }))
      .max(EVENTS_MAX),
    crest_factor_db: z.number().nullable(),
    noise_floor_dbfs: z.number().nullable(),
    snr_db: z.number().nullable(),
    hum: z.object({ freq_hz: z.number().min(0), level_dbfs: z.number() }).nullable(),
    dc_offset: z.number(),
    plosives: z.object({
      per_minute: z.number().min(0),
      events: z.array(timeEvent.extend({ low_band_peak_db: z.number() })).max(EVENTS_MAX),
    }),
    sibilance: z.object({
      ratio_p95_db: z.number().nullable(),
      peak_hz: z.number().min(0).nullable(),
      per_minute: z.number().min(0),
      events: z.array(timeEvent).max(EVENTS_MAX),
    }),
    room_decay_ms: z.number().min(0).nullable(),
    bandwidth_hz: z.number().min(0),
    f0_median_hz: z.number().min(0).nullable(),
    f0_p10_hz: z.number().min(0).nullable(),
    spectrum_third_octave_db: z
      .array(z.number())
      .length(SPECTRUM_BANDS)
      .meta({ description: "31 third-octave bands, 20 Hz to 20 kHz." }),
    levels: z.partialRecord(z.enum(QUALITY_METRICS), qualityLevel),
  })
  .meta({ id: "TakeQuality" });

const draftRef = z.string().max(DRAFT_REF_MAX);

export const alignment = z
  .object({
    method: z.enum(["ctc", "fallback"]),
    model: z.string().nullable(),
    coverage: ratio,
    mean_confidence: ratio.nullable(),
    failure_reason: z.enum(ALIGNMENT_FAILURE_REASONS).nullable(),
    skipped_bar_refs: z.array(draftRef).max(SKIPPED_BARS_MAX),
    repeated: z
      .array(z.object({ bar_id: draftRef, occurrences: z.number().int().min(2) }))
      .max(REPEATED_BARS_MAX),
  })
  .meta({ id: "Alignment" });

export const performedBar = z
  .object({
    index: z.number().int().min(0),
    bar_id: draftRef
      .nullable()
      .meta({ description: "Null when timing is per measure (fallback)." }),
    measure: z.number().int().nullable(),
    occurrence: z.number().int().min(1),
    start_ms: ms,
    end_ms: ms,
    subdivision: z.enum(["straight", "triplet"]),
    class: barClass,
    mean_rel_ms: z.number().nullable(),
    spread_ms: z.number().min(0).nullable(),
    drift_ms_per_beat: z.number().nullable(),
    written_syllables: z.number().int().min(0).nullable(),
    delivered_syllables: z.number().int().min(0),
    rate_per_s: z.number().min(0),
    syllable_flag: z.boolean(),
    unclear_words: z.number().int().min(0),
  })
  .meta({ id: "PerformedBar" });

export const alignedWord = z
  .object({
    bar_index: z.number().int().min(0),
    text: z.string(),
    start_ms: ms.nullable(),
    end_ms: ms.nullable(),
    timing_ms: ms.nullable(),
    timing_source: z.enum(["vowel_onset", "aligned"]).nullable(),
    deviation_ms: z.number().nullable(),
    confidence: ratio,
    status: z.enum(WORD_STATUSES),
    flags: z.array(z.enum(WORD_FLAGS)),
  })
  .meta({ id: "AlignedWord" });

export const pause = z
  .object({
    start_ms: ms,
    duration_ms: z.number().min(0),
    measure: z.number().int().nullable(),
    beat_position: z.number().nullable(),
    after_bar_index: z.number().int().min(0).nullable(),
    kind: z.enum(["breath", "silence"]),
  })
  .meta({ id: "Pause" });

export const deliverySummary = z
  .object({
    timing_unit: z.enum(["bars", "measures"]),
    pocket_ms: z.number().nullable(),
    pocket_label: z.enum(POCKET_LABELS).nullable(),
    tightness_ms: z.number().min(0).nullable(),
    on_grid_pct: percent.nullable(),
    delivered_rate: z.number().min(0).nullable(),
    tempo_estimate_bpm: z.number().nullable().meta({ description: "For takes without a beat." }),
    longest_run_s: z.number().min(0).nullable(),
    breaths_per_minute: z.number().min(0).nullable(),
    mid_bar_breaths: z.number().int().min(0),
    suggested_nudge: z.object({ ms: z.number().int(), reason: z.enum(NUDGE_REASONS) }).nullable(),
    skipped: z.array(z.enum(["timing", "double_sync", "bleed"])),
  })
  .meta({ id: "DeliverySummary" });

export const takePitch = z
  .object({
    has_sung_parts: z.boolean(),
    notes: z
      .array(z.object({ start_ms: ms, end_ms: ms, midi: z.number().int(), cents_off: z.number() }))
      .max(NOTES_MAX),
    in_key_pct: percent.nullable(),
    stability_cents: z.number().min(0).nullable(),
    range: z.object({ low_midi: z.number().int(), high_midi: z.number().int() }).nullable(),
  })
  .meta({ id: "TakePitch" });

export const doubleSync = z
  .object({
    main_take_id: objectId,
    median_abs_ms: z.number().min(0),
    within_30ms_pct: percent,
    bars_over_25ms: z.array(z.number().int().min(0)),
  })
  .meta({ id: "DoubleSync" });

export const beatBleed = z
  .object({
    detected: z.boolean(),
    level_db: z.number().nullable(),
    measured_offset_ms: z.number().nullable(),
    confidence: ratio.nullable(),
  })
  .meta({ id: "BeatBleed" });

export const takeAnalysis = z
  .object({
    ...analysisMeta,
    quality: takeQuality,
    alignment,
    bars: z.array(performedBar).max(PERFORMED_BARS_MAX),
    words: z.array(alignedWord).max(WORDS_MAX),
    pauses: z.array(pause).max(PAUSES_MAX),
    breaths: z.array(z.object({ start_ms: ms, end_ms: ms })).max(EVENTS_MAX),
    summary: deliverySummary,
    pitch: takePitch,
    double_sync: doubleSync.nullable(),
    bleed: beatBleed.nullable(),
  })
  .meta({ id: "TakeAnalysis" });
export type TakeAnalysis = z.infer<typeof takeAnalysis>;

const analysisProgress = z
  .object({ stage: analysisStage, percent })
  .meta({ id: "AnalysisProgress" });

function analysisEnvelope<Result extends z.ZodType>(result: Result) {
  return z.object({
    status: z.union([analysisRunStatus, z.literal("none")]),
    job: jobRef.nullable(),
    progress: analysisProgress.nullable(),
    analysis: result
      .nullable()
      .meta({ description: "The newest ready result, kept while a re-run is in progress." }),
    outdated: z.boolean().meta({ description: "A newer major or minor analyser version exists." }),
    stale_reasons: z.array(staleReason),
  });
}

export const beatAnalysisState = analysisEnvelope(beatAnalysis).meta({ id: "BeatAnalysisState" });
export type BeatAnalysisState = z.infer<typeof beatAnalysisState>;

export const takeAnalysisState = analysisEnvelope(takeAnalysis).meta({ id: "TakeAnalysisState" });
export type TakeAnalysisState = z.infer<typeof takeAnalysisState>;

export const takeAnalysisRequest = z
  .strictObject({ stages: z.enum(RERUN_STAGES).default("all") })
  .meta({
    id: "TakeAnalysisRequest",
    description: "`delivery` re-times without re-running signal and alignment.",
  });
export type TakeAnalysisRequest = z.infer<typeof takeAnalysisRequest>;

export const comparisonQuery = z.object({
  with: objectId.meta({ description: "The other take of the same song." }),
});

const unitDelivery = z.object({
  class: barClass,
  mean_rel_ms: z.number().nullable(),
  spread_ms: z.number().min(0).nullable(),
  delivered_syllables: z.number().int().min(0),
  unclear_words: z.number().int().min(0),
});

export const takeComparison = z
  .object({
    basis: z.enum(COMPARISON_BASES),
    take_id: objectId,
    with_take_id: objectId,
    version_warning: z
      .boolean()
      .meta({ description: "The analyses come from different major versions." }),
    units: z
      .array(
        z.object({
          index: z.number().int().min(0),
          label: z.string(),
          a: unitDelivery.nullable(),
          b: unitDelivery.nullable(),
          tighter: z.enum(["a", "b", "tie"]),
        }),
      )
      .max(PERFORMED_BARS_MAX),
    summaries: z.object({ a: deliverySummary, b: deliverySummary }),
    guidance: z.array(z.string()).max(GUIDANCE_MAX),
  })
  .meta({ id: "TakeComparison" });
export type TakeComparison = z.infer<typeof takeComparison>;

export const deliveryFeedbackItem = z
  .object({
    bar_index: z.number().int().min(0),
    kind: z.enum(FEEDBACK_ITEM_KINDS),
    severity: z.enum(FEEDBACK_SEVERITIES),
    text: z.string().min(1).max(FEEDBACK_ITEM_TEXT_MAX),
  })
  .meta({ id: "DeliveryFeedbackItem" });

export const deliveryFeedback = z
  .object({
    summary: z.string().min(1).max(FEEDBACK_SUMMARY_MAX),
    strengths: z.array(z.string().min(1).max(FEEDBACK_ITEM_TEXT_MAX)).max(FEEDBACK_STRENGTHS_MAX),
    items: z.array(deliveryFeedbackItem).max(FEEDBACK_ITEMS_MAX),
    drills: z.array(z.string().min(1).max(FEEDBACK_ITEM_TEXT_MAX)).max(FEEDBACK_DRILLS_MAX),
  })
  .meta({ id: "DeliveryFeedback", description: "Plain guidance; no scores or verdicts." });
export type DeliveryFeedback = z.infer<typeof deliveryFeedback>;

export const feedbackFailure = z
  .object({ code: z.enum(FEEDBACK_FAILURE_CODES), resets_at: timestamp.optional() })
  .meta({ id: "FeedbackFailure" });

export const feedbackResult = z
  .discriminatedUnion("status", [
    z.object({
      status: z.literal("ready"),
      feedback: deliveryFeedback,
      model: z.string(),
      prompt_version: z.string(),
      cost_micro_usd: z.number().int().min(0),
    }),
    z.object({ status: z.literal("failed"), ...feedbackFailure.shape }),
  ])
  .meta({
    id: "FeedbackResult",
    description: "What the `delivery_feedback` job saves through analysis.",
  });
export type FeedbackResult = z.infer<typeof feedbackResult>;

export const feedbackState = z
  .object({
    status: z.enum(FEEDBACK_STATUSES),
    analysis_id: objectId.nullable(),
    job: jobRef.nullable(),
    feedback: deliveryFeedback.nullable(),
    model: z.string().nullable(),
    failure: feedbackFailure.nullable(),
    created_at: timestamp.nullable(),
  })
  .meta({ id: "FeedbackState", description: "Feedback of the latest ready analysis." });
export type FeedbackState = z.infer<typeof feedbackState>;

export const ingestSubject = z
  .strictObject({ kind: z.enum(["beat", "take"]), id: objectId })
  .meta({ id: "IngestSubject" });

export const ingestAudioJobPayload = z.strictObject({ subject: ingestSubject });
export type IngestAudioJobPayload = z.infer<typeof ingestAudioJobPayload>;

export const analyzeBeatJobPayload = z.strictObject({ beat_id: objectId, analysis_id: objectId });
export type AnalyzeBeatJobPayload = z.infer<typeof analyzeBeatJobPayload>;

export const analyzeTakeJobPayload = z.strictObject({ take_id: objectId, analysis_id: objectId });
export type AnalyzeTakeJobPayload = z.infer<typeof analyzeTakeJobPayload>;

export const analysisEndpoints: RouteConfig[] = [
  endpoint({
    module: "analysis",
    method: "get",
    path: "/beats/{beat_id}/analysis",
    operationId: "getBeatAnalysis",
    summary: "Latest beat analysis with its running job",
    access: "verified",
    params: beatParams,
    success: { 200: ok("The beat's analysis state.", beatAnalysisState) },
  }),
  endpoint({
    module: "analysis",
    method: "post",
    path: "/beats/{beat_id}/analysis",
    operationId: "rerunBeatAnalysis",
    summary: "Re-run the beat analysis",
    description: "Returns the active job when one is queued or running. 30 re-runs an hour.",
    access: "verified",
    params: beatParams,
    success: { 202: ok("The analysis job.", jobAccepted) },
    errors: { 409: ["beat_not_ready"], 429: ["job_limit_reached"] },
  }),
  endpoint({
    module: "analysis",
    method: "get",
    path: "/takes/{take_id}/analysis",
    operationId: "getTakeAnalysis",
    summary: "Latest take analysis with bars, words and events",
    access: "verified",
    params: takeParams,
    success: { 200: ok("The take's analysis state.", takeAnalysisState) },
  }),
  endpoint({
    module: "analysis",
    method: "post",
    path: "/takes/{take_id}/analysis",
    operationId: "rerunTakeAnalysis",
    summary: "Re-run the take analysis",
    description:
      "Merges into a queued run, or marks a running one for one follow-up. 30 re-runs an hour.",
    access: "verified",
    params: takeParams,
    body: { kind: "json", schema: takeAnalysisRequest },
    success: { 202: ok("The analysis job.", jobAccepted) },
    errors: { 409: ["take_not_ready"], 429: ["job_limit_reached"] },
  }),
  endpoint({
    module: "analysis",
    method: "get",
    path: "/takes/{take_id}/analysis/comparison",
    operationId: "compareTakes",
    summary: "Bar-by-bar comparison of two takes",
    description:
      "Basis `bars` when both are aligned on the same bars, else `measures` (same beat), else `summary`.",
    access: "verified",
    params: takeParams,
    query: comparisonQuery,
    success: { 200: ok("The comparison.", takeComparison) },
    errors: { 400: ["different_songs"], 409: ["analysis_not_ready"] },
  }),
  endpoint({
    module: "analysis",
    method: "post",
    path: "/takes/{take_id}/feedback",
    operationId: "requestDeliveryFeedback",
    summary: "Ask for AI feedback on the latest analysis",
    description:
      "Queues `delivery_feedback` once per analysis. 10 an hour plus the daily AI budget.",
    access: "verified",
    params: takeParams,
    success: { 202: ok("The feedback job.", jobAccepted) },
    errors: {
      409: ["analysis_not_ready"],
      429: ["ai_budget_exceeded", "job_limit_reached"],
      503: ["ai_unavailable", "ai_paused"],
    },
  }),
  endpoint({
    module: "analysis",
    method: "get",
    path: "/takes/{take_id}/feedback",
    operationId: "getDeliveryFeedback",
    summary: "Feedback for the latest analysis",
    access: "verified",
    params: takeParams,
    success: { 200: ok("The feedback state.", feedbackState) },
  }),
];
