import { createApp } from "./app.js";
import { loadConfigOrExit } from "./config.js";
import { createLogger } from "./core/logger.js";
import { openAppDeps } from "./runtime.js";

const config = loadConfigOrExit();
const logger = createLogger(config.logLevel === "silent" ? "info" : config.logLevel);
if (config.env === "production") {
  logger.fatal("The seed writes demo data, so it refuses to run with NODE_ENV=production.");
  process.exit(1);
}

const deps = await openAppDeps(config, logger).catch((error: unknown) => {
  logger.fatal({ err: error }, "seed could not start");
  process.exit(1);
});
try {
  const { seed, seeders } = await createApp(deps).seed();
  logger.info(
    {
      seeders,
      artist_id: seed.artist?.id ?? null,
      song_id: seed.song_id,
      beat_id: seed.beat_id,
      take_id: seed.take_id,
    },
    seeders.length === 0 ? "no module seeds demo data yet" : "demo data seeded",
  );
} finally {
  await deps.db.close();
}
