import { z } from "zod";
import { loadConfigOrExit } from "./config.js";
import { connectDatabase, disconnectDatabase } from "./core/db.js";
import { createLogger } from "./core/logger.js";
import { migrateDown, migrateUp, migrationStatus } from "./core/migrations.js";

const command = z.enum(["up", "down", "status"]).safeParse(process.argv[2]);
if (!command.success) {
  process.stderr.write("Usage: migrate <up|down|status>\n");
  process.exit(2);
}

const config = loadConfigOrExit();
const logger = createLogger(config.logLevel);
const connection = await connectDatabase(config.mongodb, config.env);
try {
  switch (command.data) {
    case "up":
      logger.info({ applied: await migrateUp(connection, config.mongodb) }, "migrations applied");
      break;
    case "down":
      logger.info(
        { reverted: await migrateDown(connection, config.mongodb) },
        "migration reverted",
      );
      break;
    case "status":
      logger.info(
        { migrations: await migrationStatus(connection, config.mongodb) },
        "migration status",
      );
      break;
  }
} finally {
  await disconnectDatabase(connection);
}
