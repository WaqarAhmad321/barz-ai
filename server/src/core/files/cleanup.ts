import { z } from "zod";
import type { Clock } from "../clock.js";
import type { JobsRepository } from "../jobs/jobs.repository.js";
import type { JobQueue } from "../jobs/queue.js";
import type { Logger } from "../logger.js";
import type { Storage } from "../storage/storage.js";
import type { FilesRepository } from "./files.repository.js";

export const ORPHAN_AGE_MS = 24 * 60 * 60 * 1_000;
export const CLEANUP_SCHEDULE = { daily_at: "03:00", time_zone: "Asia/Karachi" } as const;

export interface CleanupDeps {
  storage: Storage;
  files: FilesRepository;
  jobs: JobsRepository;
  clock: Clock;
  // Off when two databases share one storage folder (the e2e stack and dev), or each would
  // delete the other's files as orphans.
  sweepOrphans: boolean;
}

export interface CleanupReport {
  temp_deleted: number;
  orphans_deleted: number;
  missing_file_ids: string[];
}

export async function cleanupStorage(deps: CleanupDeps, logger: Logger): Promise<CleanupReport> {
  const { storage, files, clock } = deps;
  const cutoff = clock.now().getTime() - ORPHAN_AGE_MS;
  const report: CleanupReport = { temp_deleted: 0, orphans_deleted: 0, missing_file_ids: [] };

  for await (const temp of storage.listTemp()) {
    if (temp.modified_at.getTime() < cutoff) {
      await storage.deleteTemp(temp.path);
      report.temp_deleted += 1;
    }
  }
  for await (const stored of deps.sweepOrphans ? storage.listObjects() : []) {
    if (stored.modified_at.getTime() < cutoff && !(await files.existsByKey(stored.key))) {
      await storage.delete(stored.key);
      report.orphans_deleted += 1;
    }
  }
  for await (const record of files.eachRecord()) {
    if ((await storage.stat(record.storage_key)) === null) {
      report.missing_file_ids.push(record.id);
      logger.error({ file_id: record.id }, "a file record points at a missing stored file");
    }
  }
  logger.info(
    {
      temp_deleted: report.temp_deleted,
      orphans_deleted: report.orphans_deleted,
      missing_files: report.missing_file_ids.length,
    },
    "storage cleanup finished",
  );
  return report;
}

export async function logOpsSummary(deps: CleanupDeps, logger: Logger): Promise<void> {
  const now = deps.clock.now();
  const stats = await deps.jobs.stats(new Date(now.getTime() - ORPHAN_AGE_MS));
  logger.info(
    {
      free_disk_bytes: await deps.storage.freeBytes(),
      stored_bytes: await deps.files.sumAllBytes(),
      active_jobs_by_type: stats.active_by_type,
      oldest_queued_wait_ms:
        stats.oldest_queued_at === null
          ? 0
          : Math.max(0, now.getTime() - stats.oldest_queued_at.getTime()),
      failed_jobs_24h: stats.failed_since,
    },
    "ops_summary",
  );
}

export function registerCleanupStorage(jobs: JobQueue, deps: CleanupDeps): void {
  jobs.register("cleanup_storage", {
    payload_schema: z.strictObject({}),
    concurrency: 1,
    timeout_ms: 30 * 60 * 1_000,
    max_attempts: 3,
    async handler(_payload, ctx) {
      const report = await cleanupStorage(deps, ctx.logger);
      await logOpsSummary(deps, ctx.logger);
      return {
        temp_deleted: report.temp_deleted,
        orphans_deleted: report.orphans_deleted,
        missing_files: report.missing_file_ids.length,
      };
    },
  });
}
