import { loadConfigOrExit } from "./config.js";
import { openDatabase } from "./core/db/connection.js";
import { createLogger } from "./core/logger.js";

// Browser journeys all come from one local address, so rate-limit counters left by earlier
// runs within the hour would refuse sign-ins and resets; each run starts with none.
const E2E_SUFFIX = "_e2e";

const config = loadConfigOrExit();
const logger = createLogger("info");
const database = new URL(config.mongodb.uri).pathname.slice(1);
if (config.env === "production" || !database.endsWith(E2E_SUFFIX)) {
  logger.error({ database }, "refusing to clear rate limits outside the e2e database");
  process.exit(1);
}
const connection = await openDatabase(config.mongodb.uri);
try {
  const { deletedCount } = await connection.collection("rate_limits").deleteMany({});
  logger.info({ cleared: deletedCount }, "e2e rate limits cleared");
} finally {
  await connection.close();
}
