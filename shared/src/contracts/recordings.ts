import type { RouteConfig } from "@asteasolutions/zod-to-openapi";
import { z } from "zod";
import { objectId, pageOf, paginationQuery, timestamp } from "./common.js";
import { jobAccepted, jobRef } from "./core.js";
import {
  audioFiles,
  ingestFailureCode,
  originalAudio,
  sortOrder,
  subjectAnalysisStatus,
} from "./beats.js";
import { created, endpoint, noContent, ok } from "./http.js";
import { MEASURES_MAX } from "./music.js";
import { DRAFT_SECTIONS_MAX, revision, songParams } from "./songs.js";
import { multiLineText, nameText, queryBoolean } from "./text.js";

export const TAKE_ROLES = ["main", "double", "adlib"] as const;
export const takeRole = z.enum(TAKE_ROLES).meta({ id: "TakeRole" });
export type TakeRole = z.infer<typeof takeRole>;

export const TAKE_SOURCES = ["recorded", "uploaded"] as const;
export const takeSource = z.enum(TAKE_SOURCES).meta({ id: "TakeSource" });

export const TIMING_HINTS = ["starts_with_beat", "contains_beat", "no_beat"] as const;
export const timingHint = z.enum(TIMING_HINTS).meta({ id: "TimingHint" });

export const LATENCY_SOURCES = ["calibrated", "estimated", "none"] as const;
export const latencySource = z.enum(LATENCY_SOURCES).meta({ id: "LatencySource" });

export const TAKE_STATUSES = ["processing", "ready", "failed"] as const;
export const takeStatus = z.enum(TAKE_STATUSES).meta({ id: "TakeStatus" });

export const INPUT_KINDS = ["builtin", "usb", "bluetooth", "unknown"] as const;
export const TAKE_SORTS = ["created_at", "name", "duration_ms"] as const;

export const TAKE_NAME_MAX = 80;
const TAKE_NOTES_MAX = 1000;
export const TAKES_PER_SONG_MAX = 300;
export const TAKE_METADATA_MAX_BYTES = 2048;
const BEAT_ANCHOR_MIN_MS = -60_000;
const BEAT_ANCHOR_MAX_MS = 600_000;
const LATENCY_MAX_MS = 1000;
export const TAKE_NUDGE_MAX_MS = 2000;
const COUNT_IN_MEASURES_MAX = 2;
const BROWSER_FAMILY_MAX = 32;
const CHANNEL_COUNT_MAX = 32;
const CONTEXT_SAMPLE_RATE_MIN_HZ = 8000;
const CONTEXT_SAMPLE_RATE_MAX_HZ = 384_000;
const IDEMPOTENCY_KEY_MIN = 8;
const IDEMPOTENCY_KEY_MAX = 64;

export const lyricScope = z
  .strictObject({
    section_indexes: z
      .array(
        z
          .number()
          .int()
          .min(0)
          .max(DRAFT_SECTIONS_MAX - 1),
      )
      .min(1)
      .max(DRAFT_SECTIONS_MAX)
      .refine((indexes) => new Set(indexes).size === indexes.length, {
        error: "Must not repeat a section.",
      }),
  })
  .meta({
    id: "LyricScope",
    description: "Sections of the pinned version; null means the whole version.",
  });
export type LyricScope = z.infer<typeof lyricScope>;

export const takeNudgeMs = z.number().int().min(-TAKE_NUDGE_MAX_MS).max(TAKE_NUDGE_MAX_MS);

const startMeasure = z.number().int().min(1).max(MEASURES_MAX).nullable();

export const takeTiming = z
  .object({
    beat_anchor_ms: z.number().int().min(BEAT_ANCHOR_MIN_MS).max(BEAT_ANCHOR_MAX_MS),
    latency_ms: z.number().int().min(0).max(LATENCY_MAX_MS),
    latency_source: latencySource,
    nudge_ms: takeNudgeMs,
    start_measure: startMeasure,
  })
  .meta({ id: "TakeTiming" });

export const captureSettings = z
  .strictObject({
    browser_family: z.string().min(1).max(BROWSER_FAMILY_MAX),
    context_sample_rate_hz: z
      .number()
      .int()
      .min(CONTEXT_SAMPLE_RATE_MIN_HZ)
      .max(CONTEXT_SAMPLE_RATE_MAX_HZ),
    input_kind: z.enum(INPUT_KINDS),
    applied: z.strictObject({
      echo_cancellation: z.boolean(),
      noise_suppression: z.boolean(),
      auto_gain_control: z.boolean(),
      channel_count: z.number().int().min(1).max(CHANNEL_COUNT_MAX),
    }),
    count_in_measures: z.number().int().min(0).max(COUNT_IN_MEASURES_MAX),
    click: z.boolean(),
  })
  .meta({ id: "CaptureSettings" });

export const takeAnalysisSummary = z
  .object({
    status: subjectAnalysisStatus,
    pocket_ms: z.number().nullable(),
    tightness_ms: z.number().min(0).nullable(),
    quality_warnings: z.number().int().min(0),
  })
  .meta({ id: "TakeAnalysisSummary" });

export const take = z
  .object({
    id: objectId,
    song_id: objectId,
    beat_id: objectId.nullable(),
    lyric_version_id: objectId.nullable(),
    lyric_scope: lyricScope.nullable(),
    source: takeSource,
    timing_hint: timingHint.nullable(),
    take_number: z.number().int().min(1),
    name: z.string(),
    notes: z.string(),
    role: takeRole,
    is_best: z.boolean(),
    status: takeStatus,
    failure_code: ingestFailureCode.nullable(),
    analysis_status: subjectAnalysisStatus,
    files: audioFiles,
    duration_ms: z.number().int().min(0).nullable(),
    original: originalAudio.nullable(),
    timing: takeTiming,
    offset_ms: z.number().int().meta({
      description: "Beat time of the take's first sample: beat_anchor_ms − latency_ms + nudge_ms.",
    }),
    capture: captureSettings.nullable(),
    cleaned_from: objectId.nullable().meta({
      description: "The take this one was cleaned from (its vocal stem); null for ordinary takes.",
    }),
    created_at: timestamp,
    updated_at: timestamp,
  })
  .meta({ id: "Take" });
export type Take = z.infer<typeof take>;

export const takeListItem = take
  .extend({ analysis: takeAnalysisSummary.nullable() })
  .meta({ id: "TakeListItem" });

export const takeCreated = take
  .extend({
    job: jobRef,
    lyrics_changed_during_recording: z.boolean().meta({
      description: "The draft changed after `draft_revision`; the take pins the current draft.",
    }),
  })
  .meta({ id: "TakeCreated" });
export type TakeCreated = z.infer<typeof takeCreated>;

export const takePage = pageOf(takeListItem).meta({ id: "TakePage" });
export type TakePage = z.infer<typeof takePage>;

const takeName = nameText({ min: 1, max: TAKE_NAME_MAX });

const metadataCommon = {
  beat_id: objectId.nullable(),
  role: takeRole.default("main"),
  name: takeName.optional().meta({ description: 'Defaults to "Take {take_number}".' }),
  draft_revision: revision.optional(),
  lyric_scope: lyricScope.nullable().default(null),
};

export const recordedTakeMetadata = z
  .strictObject({
    source: z.literal("recorded"),
    ...metadataCommon,
    timing: z.strictObject({
      beat_anchor_ms: takeTiming.shape.beat_anchor_ms,
      latency_ms: takeTiming.shape.latency_ms,
      latency_source: z.enum(["calibrated", "estimated"]),
      start_measure: startMeasure,
    }),
    capture: captureSettings,
  })
  .meta({ id: "RecordedTakeMetadata" });

export const uploadedTakeMetadata = z
  .strictObject({
    source: z.literal("uploaded"),
    ...metadataCommon,
    timing_hint: timingHint.default("starts_with_beat"),
  })
  .refine((metadata) => metadata.timing_hint !== "no_beat" || metadata.beat_id === null, {
    path: ["beat_id"],
    error: "Must be null when the take has no beat.",
  })
  .meta({ id: "UploadedTakeMetadata" });

export const takeMetadata = z
  .discriminatedUnion("source", [recordedTakeMetadata, uploadedTakeMetadata])
  .meta({ id: "TakeMetadata" });
export type TakeMetadata = z.infer<typeof takeMetadata>;

export const takeMetadataField = z
  .string()
  .max(TAKE_METADATA_MAX_BYTES)
  .transform((text, ctx): unknown => {
    try {
      return JSON.parse(text);
    } catch {
      ctx.addIssue({ code: "custom", message: "Must be JSON." });
      return z.NEVER;
    }
  })
  .pipe(takeMetadata)
  .meta({ description: "The `metadata` text field: `TakeMetadata` as JSON, at most 2 KiB." });

export const takeUpload = z
  .object({
    file: z.string().meta({
      format: "binary",
      description:
        "WAV, AIFF, FLAC, MP3, M4A, MP4, AAC, OGG, Opus or WebM, at most 100 MiB, 3 s to 10 min.",
    }),
    metadata: z
      .string()
      .max(TAKE_METADATA_MAX_BYTES)
      .meta({ description: "`TakeMetadata` as JSON." }),
  })
  .meta({ id: "TakeUpload" });

export const idempotencyKeyHeader = z.object({
  "Idempotency-Key": z
    .string()
    .min(IDEMPOTENCY_KEY_MIN)
    .max(IDEMPOTENCY_KEY_MAX)
    .regex(/^[A-Za-z0-9_-]+$/)
    .optional()
    .meta({
      description: "A retry with the same key returns the take it made; scoped to the artist.",
    }),
});

export const takePatch = z
  .strictObject({
    name: takeName.optional(),
    role: takeRole.optional(),
    notes: multiLineText({ max: TAKE_NOTES_MAX })
      .nullable()
      .optional()
      .meta({ description: "`null` empties it." }),
    is_best: z.boolean().optional(),
    nudge_ms: takeNudgeMs.optional(),
    lyric_version_id: objectId
      .optional()
      .meta({ description: "Another version of the same song." }),
    lyric_scope: lyricScope.nullable().optional(),
    beat_id: objectId.nullable().optional().meta({ description: "Uploaded takes only." }),
  })
  .meta({
    id: "TakePatch",
    description:
      "JSON Merge Patch. Nudge re-times the analysis; lyrics, scope or role re-align; a beat change re-analyses fully.",
  });
export type TakePatch = z.infer<typeof takePatch>;

export const takeListQuery = z.strictObject({
  ...paginationQuery.shape,
  role: takeRole.optional(),
  best: queryBoolean.optional(),
  beat_id: objectId.optional(),
  sort: z.enum(TAKE_SORTS).default("created_at"),
  order: sortOrder.default("desc"),
});
export type TakeListQuery = z.infer<typeof takeListQuery>;

export const takeParams = z.object({ take_id: objectId });

export const recordingsEndpoints: RouteConfig[] = [
  endpoint({
    module: "recordings",
    method: "post",
    path: "/songs/{song_id}/takes",
    operationId: "createTake",
    summary: "Create a take from a recorded or uploaded file",
    description:
      "Multipart: one `file` part and a `metadata` JSON field. Pins the lyric version, then queues ingest. A replay with the same `Idempotency-Key` answers 201 with the original take. 60 uploads an hour.",
    access: "verified",
    params: songParams,
    headers: idempotencyKeyHeader,
    body: { kind: "multipart", schema: takeUpload },
    success: { 201: created("The take in `processing` with its ingest job.", takeCreated) },
    errors: {
      409: ["take_limit"],
      415: ["unsupported_audio_format"],
      422: ["idempotency_key_reused"],
      429: ["job_limit_reached"],
    },
    error_notes: {
      404: "Also for a `beat_id` that isn't the artist's or is being deleted.",
      409: "`take_limit`: 300 takes per song.",
      422: "`idempotency_key_reused`: the key was used for another song.",
    },
  }),
  endpoint({
    module: "recordings",
    method: "get",
    path: "/songs/{song_id}/takes",
    operationId: "listTakes",
    summary: "List a song's takes",
    description: "Each item carries its analysis summary. Unknown filters are 400.",
    access: "verified",
    params: songParams,
    query: takeListQuery,
    success: { 200: ok("A page of takes.", takePage) },
  }),
  endpoint({
    module: "recordings",
    method: "get",
    path: "/takes/{take_id}",
    operationId: "getTake",
    summary: "One take",
    access: "verified",
    params: takeParams,
    success: { 200: ok("The take.", take) },
  }),
  endpoint({
    module: "recordings",
    method: "patch",
    path: "/takes/{take_id}",
    operationId: "updateTake",
    summary: "Update name, role, notes, best, nudge, lyrics or beat",
    description:
      "`is_best` unsets any other best take of the same song and role in one transaction.",
    access: "verified",
    params: takeParams,
    body: { kind: "merge_patch", schema: takePatch },
    success: { 200: ok("The updated take.", take) },
    errors: { 400: ["beat_fixed_for_recorded_take"], 429: ["job_limit_reached"] },
    error_notes: { 404: "Also for a version of another song or a beat that isn't the artist's." },
  }),
  endpoint({
    module: "recordings",
    method: "post",
    path: "/takes/{take_id}/processing",
    operationId: "retryTakeIngest",
    summary: "Retry a failed ingest",
    access: "verified",
    params: takeParams,
    success: { 202: ok("A new ingest job.", jobAccepted) },
    errors: { 409: ["not_retryable"], 429: ["job_limit_reached"] },
    error_notes: { 409: "`not_retryable`: only `ingest_failed` can be retried." },
  }),
  endpoint({
    module: "recordings",
    method: "delete",
    path: "/takes/{take_id}",
    operationId: "deleteTake",
    summary: "Delete a take",
    description:
      "Removes its files and analyses. A missing or foreign id also answers 204; a malformed id is 404.",
    access: "verified",
    params: takeParams,
    success: { 204: noContent("The take is deleted.") },
    errors: { 409: ["take_in_mix"] },
    error_notes: { 409: "`take_in_mix`: remove it from the mix first." },
  }),
];

// The beat time of a take's first sample; the one place this sum is made, on both sides.
export function takeOffsetMs(timing: {
  beat_anchor_ms: number;
  latency_ms: number;
  nudge_ms: number;
}): number {
  return timing.beat_anchor_ms - timing.latency_ms + timing.nudge_ms;
}
