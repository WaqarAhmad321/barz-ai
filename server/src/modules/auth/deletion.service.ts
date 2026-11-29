import type { Response } from "express";
import { deleteAccountJobPayload } from "@barz/shared";
import { JobDeferred, PermanentJobError } from "../../core/jobs/errors.js";
import { recheckPassword, type AuthContext } from "./auth.context.js";
import type { SessionsService } from "./sessions.service.js";
import { modulesWithoutDeleter, userDataDeleters } from "./user-data.js";

// Outlasts the longest request (the 10-minute upload timeout), so no in-flight write lands after.
export const DELETION_DELAY_MS = 15 * 60_000;
const DEFER_WHILE_RUNNING_MS = 30_000;
const DELETE_ACCOUNT_TIMEOUT_MS = 10 * 60_000;
const DELETE_ACCOUNT_ATTEMPTS = 10;

export function createDeletionService(ctx: AuthContext, sessions: SessionsService) {
  const { core, repo } = ctx;

  async function requestDeletion(res: Response, userId: string, password: string): Promise<void> {
    await recheckPassword(ctx, userId, password, "password");
    await core.withTransaction(async (session) => {
      const now = core.clock.now();
      await repo.users.markDeleting(userId, now);
      await repo.sessions.deleteAllForUser(userId);
      await repo.tokens.deleteForUser(userId);
      await core.jobs.enqueue("delete_account", { user_id: userId }, null, {
        dedupe_key: `delete_account:${userId}`,
        run_at: new Date(now.getTime() + DELETION_DELAY_MS),
        session,
      });
    });
    sessions.clearCookie(res);
  }

  // Every step is idempotent, so a retry continues where an earlier attempt stopped.
  function registerDeleteAccountJob(): void {
    core.jobs.register("delete_account", {
      payload_schema: deleteAccountJobPayload,
      concurrency: 1,
      timeout_ms: DELETE_ACCOUNT_TIMEOUT_MS,
      max_attempts: DELETE_ACCOUNT_ATTEMPTS,
      async handler({ user_id }, jobCtx) {
        const user = await repo.users.findById(user_id);
        if (user === null) {
          return undefined;
        }
        if (user.status !== "deleting") {
          throw new PermanentJobError("not_deleting", "This account is no longer being deleted.");
        }
        await core.jobs.cancelAllForUser(user_id);
        if ((await core.jobs.countRunningForUser(user_id)) > 0) {
          throw new JobDeferred(DEFER_WHILE_RUNNING_MS);
        }
        for (const { module, deleter } of userDataDeleters(core)) {
          await deleter(user_id);
          jobCtx.logger.info({ user_id, module }, "user data deleted");
        }
        await core.files.deleteAllForUser(user_id);
        await core.jobs.deleteAllForUser(user_id);
        await repo.sessions.deleteAllForUser(user_id);
        await repo.tokens.deleteForUser(user_id);
        await core.withTransaction(async (session) => {
          await core.email.queueEmail("account_deleted", user.email, {}, null, { session });
          await repo.users.deleteById(user_id);
        });
        jobCtx.logger.info({ user_id }, "account deleted");
        return undefined;
      },
    });
    core.onStart(() => {
      const missing = modulesWithoutDeleter(core);
      if (missing.length > 0) {
        core.logger.info(
          { modules: missing },
          "modules without a user-data deleter are skipped on account deletion",
        );
      }
      return Promise.resolve();
    });
  }

  return { requestDeletion, registerDeleteAccountJob };
}
