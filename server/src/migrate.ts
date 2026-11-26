import { randomBytes } from "node:crypto";
import { z } from "zod";
import { loadConfigOrExit } from "./config.js";
import { STARTUP_CONNECT_RETRY_MS, openDatabaseWithRetry } from "./core/db/connection.js";
import { migrateDown, migrateRoundTrip, migrateUp, migrationStatus } from "./core/db/migrations.js";
import { createLogger } from "./core/logger.js";

const SCRATCH_SUFFIX_BYTES = 4;

// The check runs on a throwaway database beside the configured one, never on the configured one.
function scratchDatabaseUri(uri: string): string {
  const url = new URL(uri);
  const name = url.pathname.slice(1);
  url.pathname = `/${name}_migrate_check_${randomBytes(SCRATCH_SUFFIX_BYTES).toString("hex")}`;
  return url.toString();
}

function sameOrder(left: readonly string[], right: readonly string[]): boolean {
  return left.length === right.length && left.every((name, index) => name === right[index]);
}

const command = z.enum(["up", "down", "status", "check"]).safeParse(process.argv[2]);
if (!command.success) {
  process.stderr.write("Usage: migrate <up|down|status|check>\n");
  process.exit(2);
}

const config = loadConfigOrExit();
const logger = createLogger(config.logLevel === "silent" ? "info" : config.logLevel);
const scratch = command.data === "check";
const connection = await openDatabaseWithRetry(
  scratch ? scratchDatabaseUri(config.mongodb.uri) : config.mongodb.uri,
  {
    retryForMs: STARTUP_CONNECT_RETRY_MS,
    onRetry: (attempt, error) => {
      logger.warn({ attempt, err: error }, "MongoDB is not reachable yet; retrying");
    },
  },
);
try {
  switch (command.data) {
    case "up":
      logger.info({ applied: await migrateUp(connection) }, "migrations applied");
      break;
    case "down":
      logger.info({ reverted: await migrateDown(connection) }, "migration reverted");
      break;
    case "status":
      logger.info({ migrations: await migrationStatus(connection) }, "migration status");
      break;
    case "check": {
      const roundTrip = await migrateRoundTrip(connection);
      const passed =
        sameOrder(roundTrip.reverted, [...roundTrip.applied].reverse()) &&
        sameOrder(roundTrip.reapplied, roundTrip.applied);
      if (!passed) {
        logger.error(roundTrip, "migrations did not run up, down and up again cleanly");
        process.exitCode = 1;
        break;
      }
      logger.info(
        { migrations: roundTrip.applied.length },
        "every migration ran up, down and up again on a scratch database",
      );
      break;
    }
  }
} finally {
  if (scratch) {
    await connection.dropDatabase();
  }
  await connection.close();
}
