import type { RouteConfig } from "@asteasolutions/zod-to-openapi";
import { z } from "zod";
import { objectId, timestamp } from "./common.js";
import { jobAccepted, jobRef } from "./core.js";
import { beatParams, DOWNBEAT_SHIFT_MAX } from "./beats.js";
import { endpoint, ok } from "./http.js";
import { MEASURES_MAX, musicalKey, peakLevel } from "./music.js";
import { takeParams } from "./recordings.js";
import { DRAFT_BARS_MAX, draftId } from "./songs.js";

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

export const QUALITY_STATUSES = ["ok", "check", "problem"] as const;
export const qualityStatus = z.enum(QUALITY_STATUSES).meta({ id: "QualityStatus" });
export type QualityStatus = z.infer<typeof qualityStatus>;

export const QUALITY_CHECKS = [
  "true_peak",
  "clipping",
  "level",
  "noise_floor",
  "snr",
  "hum",
  "dc_offset",
  "plosives",
  "sibilance",
  "bandwidth",
  "level_consistency",
  "bleed",
] as const;

export const QUALITY_METRICS = [
  "integrated_lufs",
  "true_peak_dbtp",
  "clipped_sample_ratio",
  "noise_floor_dbfs",
  "snr_db",
  "hum_prominence_db",
  "dc_offset",
  "plosives_per_minute",
  "sibilance_per_minute",
  "bandwidth_hz",
  "level_drift_lu",
  "bleed_level_db",
] as const;
export const QUALITY_METRIC_UNITS = [
  "LUFS",
  "dBTP",
  "ratio",
  "dBFS",
  "dB",
  "/min",
  "Hz",
  "LU",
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

export const ALIGNMENT_METHODS = ["ctc", "onset_fallback"] as const;
export const CLARITY_FLAGS = ["unclear_to_aligner", "muffled", "unplaced"] as const;
export const ALIGNMENT_FAILURE_REASONS = [
  "low_coverage",
  "no_lyrics",
  "role_adlib",
  "model_error",
] as const;
export const POCKET_LABELS = ["on_the_beat", "laid_back", "pushing"] as const;
export const NUDGE_REASONS = ["possible_latency_error", "beat_in_take"] as const;
export const GRID_SOURCES = ["beat", "estimated_from_take"] as const;
export const PRONUNCIATION_SKIP_REASONS = [
  "alignment_not_confident",
  "too_few_words",
  "no_alignment",
] as const;
export const DOUBLE_SYNC_SKIP_REASONS = ["no_best_main", "no_shared_words"] as const;
export const SECTION_HINTS = ["intro", "outro", "possible_hook"] as const;
export const ENERGY_LEVELS = ["low", "mid", "high"] as const;
export const TEMPO_SOURCES = ["detected", "hint"] as const;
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
const PICKUP_BEATS_MAX = 3;
const BEAT_SECTIONS_MAX = 40;
const KEY_NAME_MAX = 16;
const SPECTRUM_BANDS = 31;
const MAINS_50_HZ = 50;
const MAINS_60_HZ = 60;
const EVENTS_MAX = 1000;
const QUALITY_NOTES_MAX = 10;
const QUALITY_NOTE_MAX = 200;
const MODELS_MAX = 5;
const MODEL_FIELD_MAX = 128;
const REPEATED_BARS_MAX = 100;
const PERFORMED_BARS_MAX = 600;
const WORDS_MAX = 4000;
const PAUSES_MAX = 1000;
const NOTES_MAX = 2000;
const NOTE_NAME_MAX = 4;
const PHONE_CODE_MAX = 4;
const IPA_MAX = 8;
const IPA_OPTIONS_MAX = 16;
const GUIDANCE_MAX = 20;
export const FEEDBACK_SUMMARY_MAX = 400;
export const FEEDBACK_STRENGTHS_MAX = 3;
export const FEEDBACK_ITEMS_MAX = 12;
export const FEEDBACK_ITEM_TEXT_MAX = 240;
export const FEEDBACK_DRILLS_MAX = 3;
const SEMVER = /^\d+\.\d+\.\d+$/;
const CAMELOT = /^(1[0-2]|[1-9])[AB]$/;

const ms = z.number();
const nonNegative = z.number().min(0);
const ratio = z.number().min(0).max(1);
const percent = z.number().min(0).max(100);
const count = z.number().int().min(0);
const span = { start_ms: ms, end_ms: ms };

const barRef = draftId.meta({
  description: "The lyric bar id, or `measure-<n>` when timing is per measure.",
});

export const analyzerVersion = z
  .string()
  .regex(SEMVER)
  .meta({ description: "Semver of the audio service's analyser." });

const analysisMeta = {
  id: objectId,
  analyzer_version: analyzerVersion,
  models: z
    .array(
      z.object({
        name: z.string().max(MODEL_FIELD_MAX),
        revision: z.string().max(MODEL_FIELD_MAX),
      }),
    )
    .max(MODELS_MAX),
  data_file_id: objectId.nullable().meta({
    description: "JSON file with the large arrays (contours, curves), from `/files/{file_id}`.",
  }),
  duration_ms: count,
  created_at: timestamp,
  completed_at: timestamp.nullable(),
};

const tempoCandidate = z.object({ bpm: z.number(), score: ratio });

const keyRef = musicalKey.extend({
  name: z.string().max(KEY_NAME_MAX).meta({ example: "Ab minor" }),
  camelot: z.string().regex(CAMELOT),
});

export const beatAnalysis = z
  .object({
    ...analysisMeta,
    tempo: z.object({
      bpm: z.number(),
      confidence: ratio,
      candidates: z.array(tempoCandidate).max(TEMPO_CANDIDATES_MAX),
      source: z.enum(TEMPO_SOURCES),
    }),
    grid: z.object({
      beats_ms: z.array(ms).max(GRID_BEATS_MAX),
      downbeats_ms: z.array(ms).max(GRID_DOWNBEATS_MAX),
      measure_count: count,
      pickup_beats: z.number().int().min(0).max(PICKUP_BEATS_MAX),
      beat_period_ms: z.number().positive(),
      constant_tempo: z.boolean(),
      drift_ms: nonNegative,
      downbeat_confidence: ratio,
      downbeat_shift: z.number().int().min(0).max(DOWNBEAT_SHIFT_MAX),
    }),
    key: keyRef.extend({ confidence: ratio, runner_up: keyRef }),
    loudness: z.object({
      integrated_lufs: z.number().nullable(),
      true_peak_dbtp: peakLevel,
      sample_peak_dbfs: peakLevel,
      lra_lu: nonNegative.nullable(),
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

const timedEvent = { time_ms: ms, duration_ms: nonNegative };

export const qualityMetric = z
  .object({
    metric: z.enum(QUALITY_METRICS),
    value: z.number().nullable(),
    unit: z.enum(QUALITY_METRIC_UNITS),
    status: qualityStatus,
    lower_is_better: z.boolean(),
  })
  .meta({ id: "QualityMetric", description: "One A/B-comparable number with its status." });

export const takeQuality = z
  .object({
    vocal_found: z.boolean(),
    integrated_lufs: z.number().nullable(),
    active_level_dbfs: z.number().nullable(),
    noise_floor_dbfs: z.number().nullable(),
    snr_db: z.number().nullable(),
    true_peak_dbtp: peakLevel,
    sample_peak_dbfs: peakLevel,
    crest_factor_db: z.number().nullable(),
    clipped_sample_ratio: ratio,
    dc_offset: z.number(),
    f0_median_hz: nonNegative.nullable(),
    f0_p10_hz: nonNegative.nullable(),
    bandwidth_hz: nonNegative,
    room_decay_db_per_s: z.number().nullable(),
    spectrum_third_octave_db: z
      .array(z.number())
      .length(SPECTRUM_BANDS)
      .meta({ description: "31 third-octave bands, 20 Hz to 20 kHz, 0 dB at 1 kHz." }),
    clipping: z.object({
      count,
      events: z.array(z.object(timedEvent)).max(EVENTS_MAX),
      clipped_sample_ratio: ratio,
      status: qualityStatus,
      note: z.string().max(QUALITY_NOTE_MAX).nullable(),
    }),
    hum: z.object({
      freq_hz: z.union([z.literal(MAINS_50_HZ), z.literal(MAINS_60_HZ)]).nullable(),
      level_dbfs: z.number().nullable(),
      prominence_db: z.number(),
      status: qualityStatus,
    }),
    plosives: z.object({
      count: z.number().int().min(0),
      per_minute: nonNegative,
      events: z.array(z.object({ time_ms: ms, low_band_peak_db: z.number() })).max(EVENTS_MAX),
      status: qualityStatus,
    }),
    sibilance: z.object({
      ratio_p95_db: z.number().nullable(),
      peak_hz: nonNegative.nullable(),
      count: z.number().int().min(0),
      per_minute: nonNegative,
      events: z.array(z.object({ ...timedEvent, ratio_db: z.number() })).max(EVENTS_MAX),
      status: qualityStatus,
    }),
    level_consistency: z
      .object({
        window_ms: z.number().int().positive(),
        hop_ms: z.number().int().positive(),
        drift_lu: z.number().nullable(),
        spans: z
          .array(z.object({ ...span, kind: z.enum(["dip", "jump"]), delta_lu: z.number() }))
          .max(EVENTS_MAX),
        status: qualityStatus,
      })
      .meta({ description: "Short-term level over 3 s windows: overall drift, dips and jumps." }),
    statuses: z.partialRecord(z.enum(QUALITY_CHECKS), qualityStatus),
    metrics: z.array(qualityMetric).max(QUALITY_METRICS.length),
    notes: z.array(z.string().max(QUALITY_NOTE_MAX)).max(QUALITY_NOTES_MAX),
  })
  .meta({ id: "TakeQuality", description: "The audio service's signal quality, stored as-is." });
export type TakeQuality = z.infer<typeof takeQuality>;

export const takeTempo = z
  .object({
    source: z.literal("estimated_from_take"),
    bpm: z.number(),
    confidence: ratio,
    candidates: z.array(tempoCandidate).max(TEMPO_CANDIDATES_MAX),
    beats_ms: z.array(ms).max(GRID_BEATS_MAX),
    downbeats_ms: z.array(ms).max(GRID_DOWNBEATS_MAX),
  })
  .meta({
    id: "TakeTempo",
    description: "The tempo and grid estimated from a take without a beat.",
  });

export const alignment = z
  .object({
    method: z.enum(ALIGNMENT_METHODS),
    model: z
      .object({
        name: z.string().max(MODEL_FIELD_MAX),
        revision: z.string().max(MODEL_FIELD_MAX),
        variant: z.string().max(MODEL_FIELD_MAX),
      })
      .nullable(),
    coverage: ratio,
    mean_confidence: ratio.nullable(),
    margin_per_frame: z.number().nullable(),
    failure_reason: z.enum(ALIGNMENT_FAILURE_REASONS).nullable(),
    skipped_bar_refs: z.array(draftId).max(DRAFT_BARS_MAX),
    repeated: z
      .array(z.object({ bar_ref: draftId, occurrences: z.number().int().min(2) }))
      .max(REPEATED_BARS_MAX),
    unplaced: z.array(z.object({ bar_ref: draftId, index: count })).max(WORDS_MAX),
  })
  .meta({ id: "Alignment" });

export const performedBar = z
  .object({
    ref: barRef,
    occurrence: z.number().int().min(1),
    measure: z.number().int().nullable(),
    start_ms: ms,
    end_ms: ms,
    subdivision: z.enum(["straight", "triplet"]).nullable(),
    grid_step_ms: z.number().positive().nullable(),
    mean_rel_ms: z.number().nullable(),
    spread_ms: nonNegative.nullable(),
    drift_ms_per_beat: z.number().nullable(),
    bar_class: barClass,
    confident_words: count,
    written: count.nullable().meta({ description: "Written syllables; null per measure." }),
    delivered: count.meta({ description: "Delivered syllable nuclei." }),
    rate_per_s: nonNegative.nullable(),
    syllable_flag: z.boolean(),
    mid_bar_breaths: count,
  })
  .meta({ id: "PerformedBar", description: "One delivery of a lyric bar, or a measure." });

export const wordPronunciation = z
  .object({
    flag: z.boolean(),
    weakest_code: z.string().max(PHONE_CODE_MAX).nullable(),
    expected_ipa: z.array(z.string().max(IPA_MAX)).max(IPA_OPTIONS_MAX),
    heard_ipa: z.string().max(IPA_MAX).nullable(),
    weakest_confidence: ratio.nullable(),
    muffled: z.boolean(),
  })
  .meta({ id: "WordPronunciation" });

export const wordTiming = z
  .object({
    bar_ref: barRef,
    occurrence: z.number().int().min(1),
    index: count.meta({ description: "The word's position in its bar." }),
    timing_point_ms: ms,
    beat_time_ms: ms,
    timing_source: z.enum(["vowel_onset", "aligned"]),
    deviation_ms: z.number().nullable(),
    confidence: ratio,
    clarity_flags: z.array(z.enum(CLARITY_FLAGS)),
    clarity_ratio_db: z.number().nullable(),
    pronunciation: wordPronunciation.nullable(),
  })
  .meta({ id: "WordTiming" });

export const pause = z
  .object({
    start_ms: ms,
    duration_ms: nonNegative,
    measure: z.number().int().nullable(),
    beat_position: z.number().nullable(),
    after_ref: barRef.nullable(),
    kind: z.enum(["breath", "silence"]),
  })
  .meta({ id: "Pause" });

export const deliverySummary = z
  .object({
    pocket_ms: z.number().nullable(),
    pocket_label: z.enum(POCKET_LABELS).nullable(),
    tightness_ms: nonNegative.nullable(),
    on_grid_pct: percent.nullable(),
    tolerance_ms: nonNegative.nullable(),
    delivered_rate: nonNegative.nullable(),
    confident_words: count,
    suggested_nudge_ms: z.number().nullable(),
    nudge_reason: z.enum(NUDGE_REASONS).nullable(),
  })
  .meta({ id: "DeliverySummary" });

export const breathPlan = z
  .object({
    breaths_per_minute: nonNegative,
    longest_run_s: nonNegative,
    longest_run_flagged: z.boolean(),
    mid_bar_breaths: count,
  })
  .meta({ id: "BreathPlan" });

export const pronunciationSummary = z
  .object({
    available: z.boolean(),
    reason: z.enum(PRONUNCIATION_SKIP_REASONS).nullable(),
    flagged_words: count,
  })
  .meta({ id: "PronunciationSummary" });

export const takePitch = z
  .object({
    has_sung_parts: z.boolean(),
    sung_s: nonNegative,
    notes: z
      .array(
        z.object({
          ...span,
          midi: z.number().int(),
          name: z.string().max(NOTE_NAME_MAX),
          cents_off: z.number(),
        }),
      )
      .max(NOTES_MAX),
    stability_cents: nonNegative.nullable(),
    range: z
      .object({
        low_midi: z.number().int(),
        high_midi: z.number().int(),
        low_name: z.string().max(NOTE_NAME_MAX),
        high_name: z.string().max(NOTE_NAME_MAX),
      })
      .nullable(),
    in_key_pct: percent.nullable(),
  })
  .meta({ id: "TakePitch" });

export const doubleSync = z
  .object({
    available: z.boolean(),
    reason: z.enum(DOUBLE_SYNC_SKIP_REASONS).nullable(),
    median_abs_ms: nonNegative.nullable(),
    within_30ms_pct: percent.nullable(),
    loose_bar_refs: z.array(draftId).max(PERFORMED_BARS_MAX),
  })
  .meta({ id: "DoubleSync" });

export const beatBleed = z
  .object({
    detected: z.boolean(),
    level_db: z.number().nullable(),
    measured_offset_ms: z.number().nullable(),
    offset_difference_ms: z.number().nullable(),
    normalised_peak: z.number(),
    peak_to_median: z.number(),
    confidence: ratio,
    searched_ms: nonNegative,
    status: qualityStatus,
  })
  .meta({ id: "BeatBleed" });

export const takeAnalysis = z
  .object({
    ...analysisMeta,
    quality: takeQuality,
    breaths: z.array(z.object({ ...span, level_db: z.number() })).max(EVENTS_MAX),
    pitch: takePitch,
    bleed: beatBleed.nullable(),
    bleed_skipped_reason: z.literal("no_beat").nullable(),
    take_tempo: takeTempo.nullable(),
    alignment: alignment.meta({
      description:
        "A skipped alignment (no lyrics, ad-lib, model error) has method `onset_fallback` and its `failure_reason`.",
    }),
    timing_unit: z.enum(["bars", "measures"]),
    grid_source: z.enum(GRID_SOURCES).nullable(),
    timing_skipped_reason: z.literal("no_beat").nullable(),
    summary: deliverySummary,
    bars: z.array(performedBar).max(PERFORMED_BARS_MAX),
    words: z.array(wordTiming).max(WORDS_MAX),
    pauses: z.array(pause).max(PAUSES_MAX),
    breath_plan: breathPlan,
    pronunciation: pronunciationSummary,
    double_sync: doubleSync.nullable(),
  })
  .meta({
    id: "TakeAnalysis",
    description:
      "The audio service's signal, alignment and delivery results under their own names.",
  });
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

export const comparisonQuery = z.strictObject({
  with: objectId.meta({ description: "The other take of the same song." }),
});

const unitDelivery = z.object({
  bar_class: barClass,
  mean_rel_ms: z.number().nullable(),
  spread_ms: nonNegative.nullable(),
  delivered: count,
  unclear_words: count,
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
          index: count,
          label: z.string(),
          ref: barRef.nullable().meta({ description: "The lyric bar, on the `bars` basis." }),
          occurrence: z.number().int().min(1).nullable(),
          measure: z.number().int().nullable().meta({ description: "On the `measures` basis." }),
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
    bar_ref: barRef,
    occurrence: z.number().int().min(1),
    kind: z.enum(FEEDBACK_ITEM_KINDS),
    severity: z.enum(FEEDBACK_SEVERITIES),
    text: z.string().min(1).max(FEEDBACK_ITEM_TEXT_MAX),
  })
  .meta({
    id: "DeliveryFeedbackItem",
    description: "Points at one performed bar by `ref` and `occurrence`.",
  });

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
