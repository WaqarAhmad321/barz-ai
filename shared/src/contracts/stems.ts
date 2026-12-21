import type { RouteConfig } from "@asteasolutions/zod-to-openapi";
import { z } from "zod";
import { cursor, objectId, PAGE_LIMIT_MAX, timestamp } from "./common.js";
import { jobAccepted, jobRef } from "./core.js";
import { accepted, created, endpoint, noContent, ok } from "./http.js";
import { nameText } from "./text.js";

export const STEM_NAMES = ["vocals", "drums", "bass", "other"] as const;
export const stemName = z.enum(STEM_NAMES).meta({ id: "StemName" });
export type StemName = z.infer<typeof stemName>;

export const STEM_SPLIT_TITLE_MAX = 120;
export const STEM_SPLITS_PER_USER_MAX = 50;
export const STEM_SPLITS_PAGE_DEFAULT = 20;
export const STEM_RIGHTS_NOTE =
  "Only split songs you have the rights to use. Stems from other people's music are for private practice.";

export const STEM_SPLIT_STATUSES = ["queued", "running", "ready", "failed"] as const;
export const stemSplitStatus = z.enum(STEM_SPLIT_STATUSES).meta({ id: "StemSplitStatus" });
export type StemSplitStatus = z.infer<typeof stemSplitStatus>;

export const STEM_SPLIT_FAILURE_CODES = [
  "too_long",
  "duration_out_of_range",
  "audio_unreadable",
  "unsupported_audio_format",
  "quota_exceeded",
  "split_failed",
] as const;
export const stemSplitFailureCode = z
  .enum(STEM_SPLIT_FAILURE_CODES)
  .meta({ id: "StemSplitFailureCode" });
export type StemSplitFailureCode = z.infer<typeof stemSplitFailureCode>;

export const STEM_SOURCE_KINDS = ["upload", "take"] as const;
export const stemSourceKind = z.enum(STEM_SOURCE_KINDS).meta({ id: "StemSourceKind" });
export type StemSourceKind = z.infer<typeof stemSourceKind>;

export const FLOW_TEMPO_SOURCES = ["drums", "vocals"] as const;

export const stemSplitTitle = nameText({ min: 1, max: STEM_SPLIT_TITLE_MAX });

export const stemFile = z
  .object({
    file_id: objectId,
    peaks_file_id: objectId,
    duration_ms: z.number().int().min(0),
  })
  .meta({ id: "StemFile", description: "Stream both through `/files/{file_id}`." });
export type StemFile = z.infer<typeof stemFile>;

export const stemSet = z
  .object({ vocals: stemFile, drums: stemFile, bass: stemFile, other: stemFile })
  .meta({ id: "StemSet" });
export type StemSet = z.infer<typeof stemSet>;

export const flowStudy = z
  .object({
    status: z.enum(["ready", "failed"]),
    tempo_source: z.enum(FLOW_TEMPO_SOURCES).nullable(),
    bpm: z.number().nullable(),
    syllable_count: z.number().int().min(0).nullable(),
    syllables_per_beat: z.number().min(0).nullable().meta({
      description: "Syllables over the beats in the vocal's active span.",
    }),
    pocket_ms: z.number().int().nullable().meta({
      description: "Median offset of syllable onsets from the nearest sixteenth note.",
    }),
    tightness_ms: z.number().int().min(0).nullable().meta({
      description: "Median absolute spread of those offsets around the pocket.",
    }),
  })
  .meta({ id: "FlowStudy", description: "The acapella's flow; a failure never fails the split." });
export type FlowStudy = z.infer<typeof flowStudy>;

export const stemSplitSource = z
  .object({
    kind: stemSourceKind,
    file_id: objectId,
    take_id: objectId.nullable(),
    song_id: objectId.nullable(),
  })
  .meta({ id: "StemSplitSource" });

export const stemSplit = z
  .object({
    id: objectId,
    title: z.string(),
    status: stemSplitStatus,
    failure_code: stemSplitFailureCode.nullable(),
    source: stemSplitSource,
    duration_ms: z.number().int().min(0).nullable(),
    stems: stemSet.nullable().meta({ description: "Null until the split is ready." }),
    flow: flowStudy.nullable().meta({ description: "Null until the split is ready." }),
    beat_id: objectId.nullable(),
    cleaned_take_id: objectId.nullable(),
    rights_note: z.string(),
    created_at: timestamp,
    updated_at: timestamp,
  })
  .meta({ id: "StemSplit" });
export type StemSplit = z.infer<typeof stemSplit>;

export const stemSplitCreated = stemSplit.extend({ job: jobRef }).meta({ id: "StemSplitCreated" });
export type StemSplitCreated = z.infer<typeof stemSplitCreated>;

export const stemSplitPage = z
  .object({ items: z.array(stemSplit), next_cursor: cursor.nullable() })
  .meta({ id: "StemSplitPage" });
export type StemSplitPage = z.infer<typeof stemSplitPage>;

export const stemSplitListQuery = z
  .strictObject({
    limit: z.coerce.number().int().min(1).max(PAGE_LIMIT_MAX).default(STEM_SPLITS_PAGE_DEFAULT),
    cursor: cursor.optional(),
  })
  .meta({ id: "StemSplitListQuery" });
export type StemSplitListQuery = z.infer<typeof stemSplitListQuery>;

export const stemSplitUpload = z
  .object({
    file: z.string().meta({
      format: "binary",
      description: "WAV, AIFF, FLAC, MP3, M4A/AAC, OGG, Opus or WebM, at most 120 MiB.",
    }),
    title: stemSplitTitle
      .optional()
      .meta({ description: "Defaults to the file name without its extension." }),
  })
  .meta({ id: "StemSplitUpload" });

export const stemSplitFromTake = z
  .strictObject({ take_id: objectId })
  .meta({ id: "StemSplitFromTake" });
export type StemSplitFromTake = z.infer<typeof stemSplitFromTake>;

export const stemBeatRequest = z
  .strictObject({
    title: stemSplitTitle
      .optional()
      .meta({ description: 'Defaults to "<split title> (instrumental)".' }),
  })
  .meta({ id: "StemBeatRequest" });
export type StemBeatRequest = z.infer<typeof stemBeatRequest>;

export const stemSplitParams = z.object({ split_id: objectId });

const CREATE_ERRORS = {
  409: ["split_in_progress", "split_limit_reached"],
  503: ["stems_unavailable"],
} as const;
const CREATE_NOTES = {
  409: "`split_in_progress`: one split at a time per artist. `split_limit_reached`: 50 splits.",
  503: "`stems_unavailable`: stem splitting is switched off on this server.",
};

export const stemsEndpoints: RouteConfig[] = [
  endpoint({
    module: "stems",
    method: "post",
    path: "/stem-splits",
    operationId: "splitUpload",
    summary: "Split an uploaded song into four stems",
    description:
      "Multipart: one `file` part and an optional `title`. The split starts `queued`; poll the job or the split. 10 split requests an hour.",
    access: "verified",
    body: { kind: "multipart", schema: stemSplitUpload },
    success: { 201: created("The new split with its job.", stemSplitCreated) },
    errors: { ...CREATE_ERRORS, 415: ["unsupported_audio_format"], 429: ["job_limit_reached"] },
    error_notes: CREATE_NOTES,
  }),
  endpoint({
    module: "stems",
    method: "post",
    path: "/stem-splits/from-take",
    operationId: "splitTake",
    summary: "Split one of my takes into four stems",
    description: "The take's original file is the input. 10 split requests an hour.",
    access: "verified",
    body: { kind: "json", schema: stemSplitFromTake },
    success: { 201: created("The new split with its job.", stemSplitCreated) },
    errors: {
      ...CREATE_ERRORS,
      404: ["not_found"],
      409: [...CREATE_ERRORS[409], "take_not_ready"],
      422: ["audio_too_long"],
      429: ["job_limit_reached"],
    },
    error_notes: {
      ...CREATE_NOTES,
      404: "Someone else's take or an unknown id.",
      422: "`audio_too_long`: the take is longer than the split cap (6 minutes by default).",
    },
  }),
  endpoint({
    module: "stems",
    method: "get",
    path: "/stem-splits",
    operationId: "listStemSplits",
    summary: "My splits, newest first",
    access: "verified",
    query: stemSplitListQuery,
    success: { 200: ok("A page of splits.", stemSplitPage) },
  }),
  endpoint({
    module: "stems",
    method: "get",
    path: "/stem-splits/{split_id}",
    operationId: "getStemSplit",
    summary: "One split with its stems and flow study",
    access: "verified",
    params: stemSplitParams,
    success: { 200: ok("The split.", stemSplit) },
  }),
  endpoint({
    module: "stems",
    method: "delete",
    path: "/stem-splits/{split_id}",
    operationId: "deleteStemSplit",
    summary: "Delete a split and its files",
    description: "Removes the stems, peaks and uploaded source. Beats and takes made from it stay.",
    access: "verified",
    params: stemSplitParams,
    success: { 204: noContent("The split is deleted.") },
    errors: { 409: ["split_in_progress"] },
    error_notes: { 409: "`split_in_progress`: wait for the split to finish." },
  }),
  endpoint({
    module: "stems",
    method: "post",
    path: "/stem-splits/{split_id}/beat",
    operationId: "beatFromStems",
    summary: "Turn the instrumental into a beat",
    description:
      "Sums drums, bass and other and adds the result to the beat library with `import_source: stems`.",
    access: "verified",
    params: stemSplitParams,
    body: { kind: "json", schema: stemBeatRequest },
    success: { 202: accepted("The `stems_to_beat` job.", jobAccepted) },
    errors: {
      409: ["split_not_ready", "already_converted"],
      429: ["job_limit_reached"],
      503: ["stems_unavailable"],
    },
  }),
  endpoint({
    module: "stems",
    method: "post",
    path: "/stem-splits/{split_id}/cleaned-take",
    operationId: "cleanTakeFromStems",
    summary: "Save the vocal stem as a cleaned take",
    description:
      "A new take on the same song with the original's role, beat, lyrics and timing. The original is unchanged.",
    access: "verified",
    params: stemSplitParams,
    success: { 202: accepted("The `clean_take` job.", jobAccepted) },
    errors: {
      409: ["split_not_ready", "already_converted", "take_missing", "take_limit"],
      429: ["job_limit_reached"],
      503: ["stems_unavailable"],
    },
  }),
];
