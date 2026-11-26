import type { Connection } from "mongoose";
import type {
  HealthStatus,
  ReadinessCheckName,
  ReadinessChecks,
  ReadinessCheckState,
  ReadinessStatus,
} from "@barz/shared";
import type { AppConfig } from "../../config.js";
import { pingDatabase } from "../db/connection.js";
import { pendingMigrations } from "../db/migrations.js";
import { ServiceUnavailableError } from "../http/errors.js";
import type { AiClient } from "../integrations/ai.js";
import type { AudioClient } from "../integrations/audio-service.js";
import type { Mailer } from "../email/mailer.js";
import type { Logger } from "../logger.js";
import type { Storage } from "../storage/storage.js";

const BLOCKING_CHECKS: readonly ReadinessCheckName[] = ["database", "storage", "migrations"];

export interface HealthDeps {
  config: AppConfig;
  logger: Logger;
  db: Connection;
  storage: Storage;
  mailer: Mailer;
  ai: AiClient;
  audio: AudioClient;
  isShuttingDown: () => boolean;
}

export function checkLiveness({ config, ai }: HealthDeps): HealthStatus {
  return { status: "ok", version: config.appVersion, ai_provider: ai.provider };
}

async function probe(
  name: ReadinessCheckName,
  logger: Logger,
  check: () => Promise<unknown>,
): Promise<ReadinessCheckState> {
  try {
    await check();
    return "ok";
  } catch (error) {
    logger.warn({ err: error, check: name }, "readiness check failed");
    return "fail";
  }
}

async function runChecks(deps: HealthDeps): Promise<ReadinessChecks> {
  const { logger } = deps;
  const [database, storage, migrations, audio_service] = await Promise.all([
    probe("database", logger, () => pingDatabase(deps.db)),
    probe("storage", logger, () => deps.storage.checkWritable()),
    probe("migrations", logger, async () => {
      const pending = await pendingMigrations(deps.db);
      if (pending.length > 0) {
        throw new Error(`Pending migrations: ${pending.join(", ")}`);
      }
    }),
    deps.audio.health(),
  ]);
  return {
    database,
    storage,
    migrations,
    audio_service,
    mail: deps.mailer.status,
    ai: deps.ai.available ? "ok" : "unconfigured",
  };
}

function notReady(detail: string, checks?: ReadinessChecks): ServiceUnavailableError {
  return new ServiceUnavailableError("not_ready", detail, {
    extensions: checks === undefined ? {} : { checks },
  });
}

export async function checkReadiness(deps: HealthDeps): Promise<ReadinessStatus> {
  if (deps.isShuttingDown()) {
    throw notReady("BARZ is restarting. Try again in a moment.");
  }
  const checks = await runChecks(deps);
  const failing = BLOCKING_CHECKS.filter((name) => checks[name] !== "ok");
  if (failing.length > 0) {
    throw notReady(`Not ready: ${failing.join(", ")} failed. Try again in a moment.`, checks);
  }
  const degraded = Object.values(checks).some((state) => state !== "ok");
  return { status: degraded ? "degraded" : "ready", checks };
}
