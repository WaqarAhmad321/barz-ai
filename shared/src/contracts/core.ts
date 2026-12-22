import type { RouteConfig } from "@asteasolutions/zod-to-openapi";
import { z } from "zod";
import { objectId, timestamp } from "./common.js";
import { BINARY_CONTENT_TYPE, endpoint, noContent, ok } from "./http.js";

export const JOB_TYPES = [
  "send_email",
  "send_integration_event",
  "import_beat",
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
  "split_stems",
  "stems_to_beat",
  "clean_take",
] as const;
export const jobType = z.enum(JOB_TYPES).meta({ id: "JobType" });
export type JobType = z.infer<typeof jobType>;

export const JOB_STATUSES = ["queued", "running", "succeeded", "failed", "cancelled"] as const;
export const jobStatus = z.enum(JOB_STATUSES).meta({ id: "JobStatus" });
export type JobStatus = z.infer<typeof jobStatus>;

const JOB_ERROR_CODE_MAX = 64;
const JOB_ERROR_MESSAGE_MAX = 300;

export const jobRef = z
  .object({ id: objectId, status: jobStatus })
  .meta({ id: "JobRef", description: "A queued job; poll `/jobs/{id}` for its progress." });
export type JobRef = z.infer<typeof jobRef>;

export const jobAccepted = z.object({ job: jobRef }).meta({ id: "JobAccepted" });
export type JobAccepted = z.infer<typeof jobAccepted>;

export const jobError = z
  .object({
    code: z.string().max(JOB_ERROR_CODE_MAX),
    message: z.string().max(JOB_ERROR_MESSAGE_MAX),
  })
  .meta({ id: "JobError", description: "A safe error the artist may see." });

export const job = z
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
export type Job = z.infer<typeof job>;

export const jobParams = z.object({ job_id: objectId });
export const fileParams = z.object({ file_id: objectId });

export const fileQuery = z.object({
  download: z
    .literal("1")
    .optional()
    .meta({ description: "`1` serves the file as an attachment named by its `download_name`." }),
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

const binary = z.string().meta({ format: "binary" });

export const fileHeaders = z.object({
  Range: z.string().optional().meta({
    description:
      "One byte range (`bytes=0-1023`, `bytes=-500`); several or malformed ranges get the whole file.",
  }),
  "If-None-Match": z.string().optional(),
  "If-Range": z.string().optional(),
});

function fileResponses(withBody: boolean) {
  const content = withBody ? { content: { [BINARY_CONTENT_TYPE]: { schema: binary } } } : {};
  return {
    200: {
      description:
        "The whole file. `Content-Type` comes from the record; `ETag` is the quoted file id; `Accept-Ranges: bytes`; `Cache-Control: private, no-cache`; `Content-Disposition: inline` (or `attachment` with `?download=1`).",
      ...content,
    },
    206: { description: "The requested byte range with `Content-Range`.", ...content },
    304: { description: "`If-None-Match` matched the file's ETag." },
  };
}

const RANGE_NOTE =
  "Streams the owner's file with byte ranges, so audio scrubbing and waveforms work. Another user's file is 404.";

export const coreEndpoints: RouteConfig[] = [
  endpoint({
    module: "core",
    method: "get",
    path: "/files/{file_id}",
    operationId: "getFile",
    summary: "Stream a file",
    description: RANGE_NOTE,
    access: "verified",
    params: fileParams,
    query: fileQuery,
    headers: fileHeaders,
    success: fileResponses(true),
    errors: { 416: ["range_not_satisfiable"] },
  }),
  endpoint({
    module: "core",
    method: "head",
    path: "/files/{file_id}",
    operationId: "headFile",
    summary: "File headers",
    description: "The headers of the matching GET, with no body.",
    access: "verified",
    params: fileParams,
    query: fileQuery,
    headers: fileHeaders,
    success: fileResponses(false),
    errors: { 416: ["range_not_satisfiable"] },
  }),
  endpoint({
    module: "core",
    method: "get",
    path: "/jobs/{job_id}",
    operationId: "getJob",
    summary: "Job status",
    description:
      "The owner's job with progress, attempts, a safe error and the result. System jobs and other users' jobs are 404. `Cache-Control: no-store`.",
    access: "verified",
    params: jobParams,
    success: {
      200: ok("The job.", job),
    },
  }),
  endpoint({
    module: "core",
    method: "post",
    path: "/test/audio-faults",
    operationId: "armAudioFaults",
    summary: "Arm audio fault injection (test stacks only)",
    description:
      "Only with `AUDIO_FAULT_INJECTION=true` (never in production): the next `count` audio calls made for the signed-in user fail before reaching the service. Without the flag the route does not exist (404).",
    access: "user",
    body: { kind: "json", schema: audioFaultRequest },
    success: { 204: noContent("Armed.") },
    errors: { 404: ["not_found"] },
  }),
  endpoint({
    module: "core",
    method: "delete",
    path: "/test/audio-faults",
    operationId: "clearAudioFaults",
    summary: "Clear audio fault injection (test stacks only)",
    access: "user",
    success: { 204: noContent("Cleared.") },
    errors: { 404: ["not_found"] },
  }),
];
