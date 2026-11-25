import { createServer, type Server } from "node:http";
import type { Connection } from "mongoose";
import { createApp } from "./app.js";
import { loadConfigOrExit, type AppConfig } from "./config.js";
import { connectDatabase, disconnectDatabase } from "./core/db.js";
import { createLogger, type Logger } from "./core/logger.js";

const SHUTDOWN_TIMEOUT_MS = 10_000;

function listen(server: Server, port: number): Promise<void> {
  return new Promise((resolve, reject) => {
    server.once("error", reject);
    server.listen(port, () => {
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

async function start(
  config: AppConfig,
  logger: Logger,
): Promise<{ server: Server; db: Connection }> {
  const db = await connectDatabase(config.mongodb, config.env);
  const server = createServer(createApp({ config, logger, db }));
  await listen(server, config.port);
  return { server, db };
}

const config = loadConfigOrExit();
const logger = createLogger(config.logLevel);
const { server, db } = await start(config, logger).catch((error: unknown) => {
  logger.fatal({ err: error }, "startup failed");
  process.exit(1);
});
logger.info({ port: config.port, env: config.env }, "api listening");

let shuttingDown = false;

function onSignal(signal: NodeJS.Signals): void {
  if (shuttingDown) {
    return;
  }
  shuttingDown = true;
  logger.info({ signal }, "shutting down");
  setTimeout(() => {
    logger.error({ timeout_ms: SHUTDOWN_TIMEOUT_MS }, "shutdown timed out, exiting");
    process.exit(1);
  }, SHUTDOWN_TIMEOUT_MS).unref();
  closeServer(server)
    .then(() => disconnectDatabase(db))
    .then(
      () => {
        logger.info("shutdown complete");
      },
      (error: unknown) => {
        logger.error({ err: error }, "shutdown failed");
        process.exit(1);
      },
    );
}

process.once("SIGTERM", onSignal);
process.once("SIGINT", onSignal);
