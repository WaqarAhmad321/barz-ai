import { createServer, type Server } from "node:http";
import type { Connection } from "mongoose";
import { createApp, type App } from "./app.js";
import { loadConfigOrExit, type AppConfig } from "./config.js";
import { systemClock } from "./core/clock.js";
import { STARTUP_CONNECT_RETRY_MS, openDatabaseWithRetry } from "./core/db/connection.js";
import { pendingMigrations } from "./core/db/migrations.js";
import { lyricEngineNotWired } from "./core/engine.js";
import { createMailer } from "./core/email/mailer.js";
import { createAiClient } from "./core/integrations/ai.js";
import { createAudioClient } from "./core/integrations/audio-service.js";
import { createLogger, type Logger } from "./core/logger.js";
import { createDiskStorage } from "./core/storage/storage.js";

const REQUEST_TIMEOUT_MS = 10 * 60 * 1_000;
const HEADERS_TIMEOUT_MS = 60 * 1_000;
const JOB_GRACE_SHARE = 0.6;
const MIGRATE_COMMAND =
  "pnpm --filter @barz/server migrate up (the image runs node dist/migrate.js up)";

class StartupError extends Error {
  override name = "StartupError";
}

function listen(server: Server, port: number, host: string): Promise<void> {
  return new Promise((resolve, reject) => {
    server.once("error", reject);
    server.listen(port, host, () => {
      server.off("error", reject);
      resolve();
    });
  });
}

function closeServer(server: Server): Promise<void> {
  return new Promise((resolve, reject) => {
    server.close((error) => {
      if (error === undefined) {
        resolve();
      } else {
        reject(error);
      }
    });
  });
}

async function assertNoPendingMigrations(db: Connection): Promise<void> {
  const pending = await pendingMigrations(db);
  if (pending.length > 0) {
    await db.close();
    throw new StartupError(
      `Migrations are pending: ${pending.join(", ")}. Run ${MIGRATE_COMMAND} before starting the server.`,
    );
  }
}

interface Running {
  app: App;
  server: Server;
  db: Connection;
}

async function start(config: AppConfig, logger: Logger): Promise<Running> {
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
  const mailer = createMailer({ mail: config.mail, clock: systemClock, logger });
  if (config.mail.transport === "smtp" && mailer.status === "ok") {
    mailer.verify().then(
      () => {
        logger.info("SMTP connection verified");
      },
      (error: unknown) => {
        logger.warn({ err: error }, "SMTP verification failed; mail jobs will retry");
      },
    );
  }
  const app = createApp({
    config,
    logger,
    db,
    storage,
    mailer,
    ai: createAiClient({ ai: config.ai, logger }),
    audio: createAudioClient({ audio: config.audio, clock: systemClock, logger }),
    clock: systemClock,
    engine: lyricEngineNotWired,
  });
  await app.start();
  const server = createServer(
    { requestTimeout: REQUEST_TIMEOUT_MS, headersTimeout: HEADERS_TIMEOUT_MS },
    app.http,
  );
  await listen(server, config.http.port, config.http.host);
  return { app, server, db };
}

const config = loadConfigOrExit();
const logger = createLogger(config.logLevel);

process.on("uncaughtException", (error) => {
  logger.fatal({ err: error }, "uncaught exception");
  process.exit(1);
});
process.on("unhandledRejection", (reason) => {
  logger.fatal({ err: reason }, "unhandled promise rejection");
  process.exit(1);
});

const { app, server, db } = await start(config, logger).catch((error: unknown) => {
  logger.fatal({ err: error }, "startup failed");
  process.exit(1);
});
logger.info(
  { host: config.http.host, port: config.http.port, env: config.env, version: config.appVersion },
  "api listening",
);

let shuttingDown = false;

function onSignal(signal: NodeJS.Signals): void {
  if (shuttingDown) {
    return;
  }
  shuttingDown = true;
  app.beginShutdown();
  logger.info({ signal }, "shutting down");
  setTimeout(() => {
    logger.error({ timeout_ms: config.shutdownTimeoutMs }, "shutdown timed out, exiting");
    process.exit(1);
  }, config.shutdownTimeoutMs).unref();
  Promise.all([
    closeServer(server),
    app.stopJobs(Math.floor(config.shutdownTimeoutMs * JOB_GRACE_SHARE)),
  ])
    .then(() => db.close())
    .then(
      () => {
        logger.info("shutdown complete");
        process.exit(0);
      },
      (error: unknown) => {
        logger.error({ err: error }, "shutdown failed");
        process.exit(1);
      },
    );
}

process.once("SIGTERM", onSignal);
process.once("SIGINT", onSignal);
