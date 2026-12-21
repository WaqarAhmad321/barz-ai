import type { RouteConfig } from "@asteasolutions/zod-to-openapi";
import { z } from "zod";
import { objectId, pageOf, paginationQuery, rangeOrdered, timestamp } from "./common.js";
import { jobAccepted, jobRef } from "./core.js";
import { created, endpoint, noContent, ok } from "./http.js";
import {
  BEAT_BPM_MAX,
  BEAT_BPM_MIN,
  BEAT_DURATION_MAX_MS,
  beatBpm,
  keyMode,
  musicalKey,
  PITCH_CLASS_MAX,
  pitchClass,
} from "./music.js";
import { GENRE_IDS, genreId } from "./profile.js";
import { SONG_MOODS, songMood, songParams } from "./songs.js";
import { commaList, lineText, multiLineText, nameText, queryBoolean, uniqueArray } from "./text.js";

export const BEAT_STATUSES = ["processing", "ready", "failed", "deleting"] as const;
export const beatStatus = z.enum(BEAT_STATUSES).meta({ id: "BeatStatus" });
export type BeatStatus = z.infer<typeof beatStatus>;

export const BEAT_IMPORT_SOURCES = ["upload", "attachment", "link", "youtube", "stems"] as const;
export const beatImportSource = z.enum(BEAT_IMPORT_SOURCES).meta({ id: "BeatImportSource" });
export type BeatImportSource = z.infer<typeof beatImportSource>;

export const ANALYSIS_STATUSES = ["pending", "running", "ready", "failed"] as const;
export const subjectAnalysisStatus = z
  .enum(ANALYSIS_STATUSES)
  .meta({ id: "SubjectAnalysisStatus" });

export const INGEST_FAILURE_CODES = [
  "ingest_failed",
  "audio_unreadable",
  "no_audio_stream",
  "duration_out_of_range",
  "audio_response_invalid",
] as const;
export const ingestFailureCode = z.enum(INGEST_FAILURE_CODES).meta({ id: "IngestFailureCode" });

export const BEAT_SORTS = ["created_at", "title", "bpm", "duration_ms", "last_used_at"] as const;
export const SORT_ORDERS = ["asc", "desc"] as const;
export const sortOrder = z.enum(SORT_ORDERS);

export const MATCH_COMPONENTS = ["flow", "tempo", "mood", "energy", "genre", "freshness"] as const;
export const matchComponentName = z.enum(MATCH_COMPONENTS).meta({ id: "MatchComponent" });

export const BEAT_TITLE_MAX = 120;
const PRODUCER_MAX = 120;
const LICENSE_NOTE_MAX = 500;
const BEAT_NOTES_MAX = 2000;
export const BEAT_TAGS_MAX = 3;
export const CUSTOM_TAGS_MAX = 10;
const CUSTOM_TAG_MIN = 2;
const CUSTOM_TAG_MAX = 30;
export const DOWNBEAT_SHIFT_MAX = 3;
const BPM_STEP = 0.01;
const BEAT_SEARCH_MAX = 100;
export const BEAT_MATCH_LIMIT_DEFAULT = 10;
export const BEAT_MATCH_LIMIT_MAX = 50;
const BEAT_STATUS_FILTER_MAX = 3;
const TAG_FILTER_MAX = 10;
const AI_REASON_MAX = 160;
const RULE_REASON_MAX = 200;

export const customTag = nameText({ min: CUSTOM_TAG_MIN, max: CUSTOM_TAG_MAX })
  .overwrite((value) => value.toLowerCase())
  .regex(/^[\p{L}\p{N} -]+$/u, "Use letters, digits, spaces and hyphens only.")
  .meta({
    description:
      "Lower-cased, trimmed, inner spaces collapsed; 2–30 letters, digits, spaces or hyphens.",
  });

const confidence = z.number().min(0).max(1);

export const detectedKey = musicalKey.extend({ confidence }).meta({ id: "DetectedKey" });

export const audioFiles = z
  .object({
    original_id: objectId,
    processing_id: objectId.nullable(),
    sync_id: objectId.nullable(),
    stream_id: objectId.nullable(),
    peaks_id: objectId.nullable(),
  })
  .meta({
    id: "AudioFiles",
    description:
      "Core file ids, streamed from `/files/{file_id}`; all but the original are null until ingest.",
  });

export const originalAudio = z
  .object({
    format: z.string(),
    codec: z.string(),
    sample_rate_hz: z.number().int().min(1),
    channels: z.number().int().min(1),
    bit_depth: z.number().int().min(1).nullable(),
  })
  .meta({ id: "OriginalAudio" });

export const beatUsage = z
  .object({
    songs: z.number().int().min(0),
    takes: z.number().int().min(0),
    mixes: z.number().int().min(0),
  })
  .meta({ id: "BeatUsage" });
export type BeatUsage = z.infer<typeof beatUsage>;

export const beat = z
  .object({
    id: objectId,
    title: z.string(),
    producer: z.string().nullable(),
    license_note: z.string().nullable(),
    notes: z.string().nullable(),
    status: beatStatus,
    failure_code: ingestFailureCode.nullable(),
    analysis_status: subjectAnalysisStatus,
    files: audioFiles,
    duration_ms: z.number().int().min(0).nullable(),
    original: originalAudio.nullable(),
    bpm_detected: beatBpm.nullable(),
    bpm_confidence: confidence.nullable(),
    bpm_confirmed: beatBpm.nullable(),
    bpm: beatBpm
      .nullable()
      .meta({ description: "Effective BPM: the confirmed one, else the detected one." }),
    key_detected: detectedKey.nullable(),
    key_confirmed: musicalKey.nullable(),
    key: musicalKey.nullable().meta({ description: "Effective key." }),
    downbeat_shift: z.number().int().min(0).max(DOWNBEAT_SHIFT_MAX),
    grid_revision: z.number().int().min(0),
    energy_mean: confidence.nullable(),
    moods: z.array(songMood),
    genres: z.array(genreId),
    custom_tags: z.array(z.string()),
    import_source: beatImportSource.meta({
      description: "How the beat arrived: the upload form, or an import from WhatsApp.",
    }),
    archived_at: timestamp.nullable(),
    last_used_at: timestamp.nullable(),
    created_at: timestamp,
    updated_at: timestamp,
  })
  .meta({ id: "Beat" });
export type Beat = z.infer<typeof beat>;

export const beatDetail = beat.extend({ usage: beatUsage }).meta({ id: "BeatDetail" });
export type BeatDetail = z.infer<typeof beatDetail>;

export const beatUploaded = beat.extend({ job: jobRef }).meta({ id: "BeatUploaded" });
export type BeatUploaded = z.infer<typeof beatUploaded>;

export const beatPage = pageOf(beat).meta({ id: "BeatPage" });
export type BeatPage = z.infer<typeof beatPage>;

export const beatTitle = lineText({ min: 1, max: BEAT_TITLE_MAX });

export const beatUpload = z
  .object({
    file: z.string().meta({
      format: "binary",
      description:
        "WAV, AIFF, FLAC, MP3, M4A/AAC, OGG, Opus or WebM, at most 120 MiB, 10 s to 10 min.",
    }),
    title: beatTitle
      .optional()
      .meta({ description: "Defaults to the file name without its extension." }),
  })
  .meta({ id: "BeatUpload" });

const queryBpm = z.coerce.number().min(BEAT_BPM_MIN).max(BEAT_BPM_MAX);
const queryDuration = z.coerce.number().int().min(0).max(BEAT_DURATION_MAX_MS);

export const beatListQuery = z
  .strictObject({
    ...paginationQuery.shape,
    bpm_min: queryBpm.optional(),
    bpm_max: queryBpm.optional(),
    include_half_double: queryBoolean.default(false),
    key: z.coerce
      .number()
      .int()
      .min(0)
      .max(PITCH_CLASS_MAX)
      .optional()
      .meta({ description: "Effective key's pitch class." }),
    mode: keyMode.optional(),
    moods: commaList(songMood, SONG_MOODS.length).optional(),
    genres: commaList(genreId, GENRE_IDS.length).optional(),
    tags: commaList(customTag, TAG_FILTER_MAX)
      .optional()
      .meta({ description: "Custom tags, normalised like stored ones; any of." }),
    q: lineText({ min: 1, max: BEAT_SEARCH_MAX }).optional(),
    status: commaList(z.enum(["processing", "ready", "failed"]), BEAT_STATUS_FILTER_MAX).optional(),
    archived: queryBoolean.default(false),
    duration_min_ms: queryDuration.optional(),
    duration_max_ms: queryDuration.optional(),
    sort: z.enum(BEAT_SORTS).default("created_at"),
    order: sortOrder.default("desc"),
  })
  .refine((query) => rangeOrdered(query.bpm_min, query.bpm_max), {
    path: ["bpm_min"],
    error: "Must not be above bpm_max.",
  })
  .refine((query) => rangeOrdered(query.duration_min_ms, query.duration_max_ms), {
    path: ["duration_min_ms"],
    error: "Must not be above duration_max_ms.",
  });
export type BeatListQuery = z.infer<typeof beatListQuery>;

export const beatTag = z
  .object({ tag: z.string(), count: z.number().int().min(1) })
  .meta({ id: "BeatTag" });
export const beatTagList = z.object({ items: z.array(beatTag) }).meta({ id: "BeatTagList" });
export type BeatTagList = z.infer<typeof beatTagList>;

export const beatPatch = z
  .strictObject({
    title: beatTitle.optional(),
    producer: lineText({ max: PRODUCER_MAX }).nullable().optional(),
    license_note: multiLineText({ max: LICENSE_NOTE_MAX }).nullable().optional(),
    notes: multiLineText({ max: BEAT_NOTES_MAX }).nullable().optional(),
    moods: uniqueArray(songMood, { max: BEAT_TAGS_MAX }).nullable().optional(),
    genres: uniqueArray(genreId, { max: BEAT_TAGS_MAX }).nullable().optional(),
    custom_tags: z
      .array(customTag)
      .max(CUSTOM_TAGS_MAX)
      .overwrite((tags) => [...new Set(tags)])
      .nullable()
      .optional()
      .meta({ description: "Duplicates collapse to one." }),
    bpm_confirmed: beatBpm
      .multipleOf(BPM_STEP)
      .nullable()
      .optional()
      .meta({ description: "`null` returns to the detected BPM." }),
    downbeat_shift: z.number().int().min(0).max(DOWNBEAT_SHIFT_MAX).optional(),
    key_confirmed: z.strictObject({ pitch_class: pitchClass, mode: keyMode }).nullable().optional(),
    archived: z.boolean().optional(),
  })
  .meta({
    id: "BeatPatch",
    description:
      "JSON Merge Patch. `bpm_confirmed`, `downbeat_shift` and `key_confirmed` need a ready analysis and queue a new beat analysis.",
  });
export type BeatPatch = z.infer<typeof beatPatch>;

export const beatParams = z.object({ beat_id: objectId });

export const matchComponent = z
  .object({
    name: matchComponentName,
    weight: z.number().int().min(0).max(100),
    score: z.number().min(0).max(100),
    reason: z.string().max(RULE_REASON_MAX),
  })
  .meta({ id: "BeatMatchComponent" });

export const beatMatch = z
  .object({ beat, score: z.number().min(0).max(100), components: z.array(matchComponent) })
  .meta({ id: "BeatMatch" });
export type BeatMatch = z.infer<typeof beatMatch>;

export const beatMatchList = z.object({ items: z.array(beatMatch) }).meta({ id: "BeatMatchList" });
export type BeatMatchList = z.infer<typeof beatMatchList>;

export const beatMatchQuery = z.strictObject({
  limit: z.coerce.number().int().min(1).max(BEAT_MATCH_LIMIT_MAX).default(BEAT_MATCH_LIMIT_DEFAULT),
});

export const aiRankedBeat = z
  .object({
    beat,
    rule_score: z.number().min(0).max(100),
    ai_score: z.number().int().min(0).max(100).nullable(),
    reason: z.string().max(AI_REASON_MAX).nullable(),
  })
  .meta({ id: "AiRankedBeat" });

export const aiRankedBeatList = z.object({ items: z.array(aiRankedBeat) }).meta({
  id: "AiRankedBeatList",
  description: "In the AI's order; beats it didn't score have `ai_score: null`.",
});
export type AiRankedBeatList = z.infer<typeof aiRankedBeatList>;

export const beatsEndpoints: RouteConfig[] = [
  endpoint({
    module: "beats",
    method: "post",
    path: "/beats",
    operationId: "uploadBeat",
    summary: "Upload a beat",
    description:
      "Multipart: one `file` part and an optional `title` field. The beat starts `processing`; the body carries the ingest job. 30 uploads an hour.",
    access: "verified",
    body: { kind: "multipart", schema: beatUpload },
    success: { 201: created("The new beat with its ingest job.", beatUploaded) },
    errors: {
      409: ["duplicate_beat"],
      415: ["unsupported_audio_format"],
      429: ["job_limit_reached"],
    },
    problem_extensions: { 409: { existing_beat_id: objectId } },
    error_notes: { 409: "`duplicate_beat` carries `existing_beat_id`; the new file is deleted." },
  }),
  endpoint({
    module: "beats",
    method: "get",
    path: "/beats",
    operationId: "listBeats",
    summary: "List beats with filters and sort",
    description: "All given filters apply together; an unknown sort or filter is 400.",
    access: "verified",
    query: beatListQuery,
    success: { 200: ok("A page of beats.", beatPage) },
  }),
  endpoint({
    module: "beats",
    method: "get",
    path: "/beats/tags",
    operationId: "listBeatTags",
    summary: "My custom tags with counts",
    access: "verified",
    success: { 200: ok("Every custom tag of the artist.", beatTagList) },
  }),
  endpoint({
    module: "beats",
    method: "get",
    path: "/beats/{beat_id}",
    operationId: "getBeat",
    summary: "One beat with its usage",
    access: "verified",
    params: beatParams,
    success: { 200: ok("The beat.", beatDetail) },
  }),
  endpoint({
    module: "beats",
    method: "patch",
    path: "/beats/{beat_id}",
    operationId: "updateBeat",
    summary: "Update details, tags, BPM, downbeat, key or archived",
    access: "verified",
    params: beatParams,
    body: { kind: "merge_patch", schema: beatPatch },
    success: { 200: ok("The updated beat.", beat) },
    errors: { 400: ["custom_tag_limit"], 409: ["beat_not_ready"], 429: ["job_limit_reached"] },
    error_notes: {
      400: "`custom_tag_limit`: the artist already has 200 distinct custom tags.",
      409: "`beat_not_ready`: grid fields before the first ready analysis.",
    },
  }),
  endpoint({
    module: "beats",
    method: "post",
    path: "/beats/{beat_id}/processing",
    operationId: "retryBeatIngest",
    summary: "Retry a failed ingest",
    access: "verified",
    params: beatParams,
    success: { 202: ok("A new ingest job.", jobAccepted) },
    errors: { 409: ["not_retryable"], 429: ["job_limit_reached"] },
    error_notes: { 409: "`not_retryable`: the failure is permanent." },
  }),
  endpoint({
    module: "beats",
    method: "delete",
    path: "/beats/{beat_id}",
    operationId: "deleteBeat",
    summary: "Delete an unused beat",
    description:
      "Unlinks songs, deletes files and analyses. A missing or foreign id also answers 204; a malformed id is 404.",
    access: "verified",
    params: beatParams,
    success: { 204: noContent("The beat is deleted.") },
    errors: { 409: ["beat_in_use"] },
    problem_extensions: { 409: { usage: beatUsage } },
    error_notes: {
      409: "`beat_in_use` carries `usage`: takes or mixes were made on it; archive it instead.",
    },
  }),
  endpoint({
    module: "beats",
    method: "get",
    path: "/songs/{song_id}/beat-matches",
    operationId: "listBeatMatches",
    summary: "Rule-ranked beat matches for a song",
    description:
      "Scores up to 200 ready, unarchived beats 0–100 on flow 30, tempo 15, mood 20, energy 10, genre 15 and freshness 10.",
    access: "verified",
    params: songParams,
    query: beatMatchQuery,
    success: { 200: ok("The top matches.", beatMatchList) },
  }),
  endpoint({
    module: "beats",
    method: "post",
    path: "/songs/{song_id}/beat-matches/ai-rank",
    operationId: "aiRankBeats",
    summary: "AI re-rank of the top 20 rule matches",
    description: "20 calls an hour plus the daily AI budget.",
    access: "verified",
    params: songParams,
    success: { 200: ok("The AI's order with a reason each.", aiRankedBeatList) },
    errors: {
      409: ["no_candidates"],
      429: ["ai_budget_exceeded"],
      503: ["ai_unavailable", "ai_paused"],
    },
  }),
];
