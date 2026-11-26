import type { JobDto } from "@barz/shared";
import type { JobRecord } from "./jobs.repository.js";

export function toJobDto(job: JobRecord): JobDto {
  return {
    id: job.id,
    type: job.type,
    status: job.status,
    progress: job.progress,
    attempts: job.attempts,
    max_attempts: job.max_attempts,
    error: job.error === null ? null : { code: job.error.code, message: job.error.message },
    result: job.result,
    created_at: job.created_at.toISOString(),
    updated_at: job.updated_at.toISOString(),
    finished_at: job.finished_at?.toISOString() ?? null,
  };
}
