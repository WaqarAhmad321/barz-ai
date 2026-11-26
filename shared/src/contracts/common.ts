import { z } from "zod";

export const API_BASE_PATH = "/api/v1";
export const PAGE_LIMIT_DEFAULT = 20;
export const PAGE_LIMIT_MAX = 100;
const CURSOR_MAX_LENGTH = 512;

export const objectId = z
  .string()
  .regex(/^[0-9a-fA-F]{24}$/, "Must be a 24-character hexadecimal id.")
  .meta({
    id: "ObjectId",
    description: "A 24-character hexadecimal record id.",
    example: "65f1c0ffee0123456789abcd",
  });
export type ObjectId = z.infer<typeof objectId>;

export const timestamp = z.iso
  .datetime()
  .meta({ description: "An RFC 3339 timestamp in UTC.", example: "2026-11-26T10:15:00.000Z" });
export type Timestamp = z.infer<typeof timestamp>;

export const cursor = z
  .string()
  .min(1)
  .max(CURSOR_MAX_LENGTH)
  .regex(/^[A-Za-z0-9_-]+$/, "Must be a cursor returned by a previous page.")
  .meta({ description: "Opaque cursor from the previous page's next_cursor." });

export const paginationQuery = z.object({
  limit: z.coerce.number().int().min(1).max(PAGE_LIMIT_MAX).default(PAGE_LIMIT_DEFAULT),
  cursor: cursor.optional(),
});
export type PaginationQuery = z.infer<typeof paginationQuery>;

export function pageOf<Item extends z.ZodType>(item: Item) {
  return z.object({
    items: z.array(item),
    next_cursor: cursor.nullable(),
  });
}
export interface Page<Item> {
  items: Item[];
  next_cursor: string | null;
}

export const PROBLEM_STATUS = {
  validation_failed: 400,
  invalid_json: 400,
  upload_missing: 400,
  unauthenticated: 401,
  email_not_verified: 403,
  origin_rejected: 403,
  not_found: 404,
  method_not_allowed: 405,
  payload_too_large: 413,
  file_too_large: 413,
  quota_exceeded: 413,
  unsupported_media_type: 415,
  unsupported_audio_format: 415,
  unsupported_image_format: 415,
  range_not_satisfiable: 416,
  rate_limited: 429,
  job_limit_reached: 429,
  internal_error: 500,
  ai_unavailable: 503,
  audio_service_unavailable: 503,
  not_ready: 503,

  token_invalid: 400,
  password_incorrect: 400,
  invalid_credentials: 401,
  email_already_verified: 409,
  image_too_small: 400,
  image_unreadable: 400,
  revision_conflict: 409,
  song_limit_reached: 409,
  draft_limit_reached: 409,
  version_limit_reached: 409,
  draft_target_changed: 409,
  version_in_use: 409,
  beat_not_found: 404,
  beat_unavailable: 409,
  custom_tag_limit: 400,
  duplicate_beat: 409,
  beat_in_use: 409,
  beat_not_ready: 409,
  no_candidates: 409,
  beat_fixed_for_recorded_take: 400,
  take_limit: 409,
  take_in_mix: 409,
  not_retryable: 409,
  idempotency_key_reused: 422,
  different_songs: 400,
  analysis_not_ready: 409,
  take_not_ready: 409,
  not_latest_message: 409,
  generation_in_progress: 409,
  target_not_found: 409,
  suggestion_resolved: 409,
  ai_refused: 422,
  ai_budget_exceeded: 429,
  ai_invalid_output: 502,
  ai_paused: 503,
  server_restarting: 503,
  invalid_range: 400,
  mix_exists: 409,
  nothing_to_mix: 409,
  take_not_in_song: 409,
  track_exists: 409,
  track_limit: 409,
  take_missing: 409,
  mix_too_long: 409,
  no_full_render: 409,
  render_not_ready: 409,
  revision_required: 428,
} as const;

export type ProblemCode = keyof typeof PROBLEM_STATUS;

export type ProblemCodeWithStatus<Status extends number> = {
  [Code in ProblemCode]: (typeof PROBLEM_STATUS)[Code] extends Status ? Code : never;
}[ProblemCode];

function isProblemCode(value: string): value is ProblemCode {
  return Object.hasOwn(PROBLEM_STATUS, value);
}

export const PROBLEM_CODES: readonly ProblemCode[] =
  Object.keys(PROBLEM_STATUS).filter(isProblemCode);

export const problemCode = z.enum(PROBLEM_CODES).meta({
  id: "ProblemCode",
  description: "Stable machine-readable error code from the catalogue.",
});

export const PROBLEM_TYPE_PREFIX = "urn:barz:problem:";

export function problemType(code: ProblemCode): string {
  return `${PROBLEM_TYPE_PREFIX}${code}`;
}

export const ROOT_FIELD_ERROR_KEY = "_root";

export const problemDetails = z
  .looseObject({
    type: z.string().meta({ description: "`urn:barz:problem:<code>`." }),
    title: z.string(),
    status: z.number().int().min(400).max(599),
    detail: z.string().meta({ description: "What happened and what to do next, safe to show." }),
    code: problemCode,
    request_id: z
      .string()
      .meta({ description: "The request id, also in the X-Request-Id header and the log line." }),
    errors: z.record(z.string(), z.array(z.string())).optional().meta({
      description:
        "Field path to messages on 400 validation_failed; form-level issues use `_root`.",
    }),
  })
  .meta({
    id: "Problem",
    description:
      "RFC 9457 problem details. Some codes carry extra fields (revision_conflict carries `current`).",
  });
export type ProblemDetails = z.infer<typeof problemDetails>;

export const PROBLEM_CONTENT_TYPE = "application/problem+json";

export function problemResponse(description: string, schema: z.ZodType = problemDetails) {
  return { description, content: { [PROBLEM_CONTENT_TYPE]: { schema } } };
}

export const internalErrorResponse = problemResponse(
  "500 `internal_error`: an unexpected failure. The detail is generic; the log holds the cause under the `request_id`.",
);

export function methodNotAllowedResponse(allowedMethods: readonly string[]) {
  return {
    ...problemResponse(
      `405 \`method_not_allowed\`: any method other than ${allowedMethods.join(" or ")}.`,
    ),
    headers: z.object({
      Allow: z.string().meta({
        description: "The methods this path accepts.",
        example: allowedMethods.join(", "),
      }),
    }),
  };
}

export const MIB = 1024 * 1024;

export const FILE_KINDS = ["avatar", "beat", "take", "render", "analysis"] as const;
export const fileKind = z.enum(FILE_KINDS).meta({ id: "FileKind" });
export type FileKind = z.infer<typeof fileKind>;

export const UPLOAD_KINDS = ["avatar", "beat", "take"] as const;
export type UploadKind = (typeof UPLOAD_KINDS)[number];

export interface UploadLimit {
  max_bytes: number;
  extensions: readonly string[];
  unsupported_code: ProblemCodeWithStatus<415>;
}

// Keyed by the extension file-type detects: browser recordings sniff as webm or mp4 video.
export const UPLOAD_LIMITS = {
  avatar: {
    max_bytes: 5 * MIB,
    extensions: ["jpg", "png", "webp"],
    unsupported_code: "unsupported_image_format",
  },
  beat: {
    max_bytes: 120 * MIB,
    extensions: ["wav", "aif", "flac", "mp3", "m4a", "aac", "ogg", "opus", "webm"],
    unsupported_code: "unsupported_audio_format",
  },
  take: {
    max_bytes: 100 * MIB,
    extensions: ["wav", "aif", "flac", "mp3", "m4a", "mp4", "aac", "ogg", "opus", "webm"],
    unsupported_code: "unsupported_audio_format",
  },
} as const satisfies Record<UploadKind, UploadLimit>;

export const JOB_TYPES = [
  "send_email",
  "cleanup_storage",
  "delete_account",
  "purge_song",
  "ingest_audio",
  "analyze_beat",
  "analyze_take",
  "delivery_feedback",
  "ai_chat_summary",
  "render_chain",
  "render_mix",
  "render_master",
  "mix_feedback",
  "render_sweep",
] as const;
export const jobType = z.enum(JOB_TYPES).meta({ id: "JobType" });
export type JobType = z.infer<typeof jobType>;

export const JOB_STATUSES = ["queued", "running", "succeeded", "failed", "cancelled"] as const;
export const jobStatus = z.enum(JOB_STATUSES).meta({ id: "JobStatus" });
export type JobStatus = z.infer<typeof jobStatus>;

export const JOB_ERROR_CODE_MAX_LENGTH = 64;
export const JOB_ERROR_MESSAGE_MAX_LENGTH = 300;

export const jobError = z
  .object({
    code: z.string().min(1).max(JOB_ERROR_CODE_MAX_LENGTH),
    message: z
      .string()
      .max(JOB_ERROR_MESSAGE_MAX_LENGTH)
      .meta({ description: "Safe to show the artist." }),
  })
  .meta({ id: "JobError" });
export type JobError = z.infer<typeof jobError>;

export const jobDto = z
  .object({
    id: objectId,
    type: jobType,
    status: jobStatus,
    progress: z.number().int().min(0).max(100),
    attempts: z.number().int().min(0),
    max_attempts: z.number().int().min(1),
    error: jobError.nullable(),
    result: z
      .record(z.string(), z.unknown())
      .nullable()
      .meta({ description: "Resource ids the job produced; never file paths." }),
    created_at: timestamp,
    updated_at: timestamp,
    finished_at: timestamp.nullable(),
  })
  .meta({ id: "Job", description: "A background job's status. The payload is never shown." });
export type JobDto = z.infer<typeof jobDto>;

export const jobRef = jobDto
  .pick({ id: true, status: true })
  .meta({ id: "JobRef", description: "The job a 202 answer started; poll GET /jobs/{id}." });
export type JobRef = z.infer<typeof jobRef>;

export const jobParams = z.object({ job_id: objectId });
export const fileParams = z.object({ file_id: objectId });

export const fileQuery = z.object({
  download: z
    .literal("1")
    .optional()
    .meta({ description: "1 answers Content-Disposition: attachment with the file's name." }),
});

export const AUDIO_FAULT_MODES = ["unavailable", "rejected"] as const;
export const AUDIO_FAULT_COUNT_MAX = 10;
export const audioFaultRequest = z
  .strictObject({
    mode: z.enum(AUDIO_FAULT_MODES),
    count: z.number().int().min(1).max(AUDIO_FAULT_COUNT_MAX),
  })
  .meta({ id: "AudioFaultRequest" });
export type AudioFaultRequest = z.infer<typeof audioFaultRequest>;
export type AudioFaultMode = AudioFaultRequest["mode"];
