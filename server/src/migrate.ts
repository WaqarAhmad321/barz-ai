import { z } from "zod";
import { loadConfigOrExit } from "./config.js";
import { STARTUP_CONNECT_RETRY_MS, openDatabaseWithRetry } from "./core/db/connection.js";
import { migrateDown, migrateUp, migrationStatus } from "./core/db/migrations.js";
import { createLogger } from "./core/logger.js";

const command = z.enum(["up", "down", "status"]).safeParse(process.argv[2]);
if (!command.success) {
  process.stderr.write("Usage: migrate <up|down|status>\n");
  process.exit(2);
}

const config = loadConfigOrExit();
const logger = createLogger(config.logLevel === "silent" ? "info" : config.logLevel);
const connection = await openDatabaseWithRetry(config.mongodb.uri, {
  retryForMs: STARTUP_CONNECT_RETRY_MS,
  onRetry: (attempt, error) => {
    logger.warn({ attempt, err: error }, "MongoDB is not reachable yet; retrying");
  },
});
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
  }
} finally {
  await connection.close();
}
