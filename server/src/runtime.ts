import type { Connection } from "mongoose";
import type { AppDeps } from "./app.js";
import type { AppConfig } from "./config.js";
import { systemClock } from "./core/clock.js";
import { STARTUP_CONNECT_RETRY_MS, openDatabaseWithRetry } from "./core/db/connection.js";
import { pendingMigrations } from "./core/db/migrations.js";
import { createMailer } from "./core/email/mailer.js";
import { lyricEngineNotWired } from "./core/engine.js";
import { createAiClient } from "./core/integrations/ai.js";
import { createAudioClient } from "./core/integrations/audio-service.js";
import type { Logger } from "./core/logger.js";
import { createDiskStorage } from "./core/storage/storage.js";

const MIGRATE_COMMAND =
  "pnpm --filter @barz/server migrate up (the image runs node dist/migrate.js up)";

export class StartupError extends Error {
  override name = "StartupError";
}

async function assertNoPendingMigrations(db: Connection): Promise<void> {
  const pending = await pendingMigrations(db);
  if (pending.length > 0) {
    await db.close();
    throw new StartupError(
      `Migrations are pending: ${pending.join(", ")}. Run ${MIGRATE_COMMAND} first.`,
    );
  }
}

// The real collaborators createApp takes, shared by the server and the seed script.
export async function openAppDeps(config: AppConfig, logger: Logger): Promise<AppDeps> {
  const storage = createDiskStorage(config.storage.dir);
  await storage.checkWritable().catch((error: unknown) => {
    throw new StartupError("STORAGE_DIR must be an existing, writable folder.", { cause: error });
  });
  const db = await openDatabaseWithRetry(config.mongodb.uri, {
    retryForMs: STARTUP_CONNECT_RETRY_MS,
    onRetry: (attempt, error) => {
      logger.warn({ attempt, err: error }, "MongoDB is not reachable yet; retrying");
    },
  });
  await assertNoPendingMigrations(db);
  return {
    config,
    logger,
    db,
    storage,
    mailer: createMailer({ mail: config.mail, clock: systemClock, logger }),
    ai: createAiClient({ ai: config.ai, logger }),
    audio: createAudioClient({ audio: config.audio, clock: systemClock, logger }),
    clock: systemClock,
    engine: lyricEngineNotWired,
  };
}
