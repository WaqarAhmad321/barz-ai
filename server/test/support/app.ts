import { randomUUID } from "node:crypto";
import type { Express } from "express";
import mongoose, { type Connection } from "mongoose";
import { inject } from "vitest";
import { createApp } from "../../src/app.js";
import type { AppConfig } from "../../src/config.js";
import { connectDatabase, disconnectDatabase } from "../../src/core/db.js";
import { createLogger } from "../../src/core/logger.js";
import { migrateUp } from "../../src/core/migrations.js";
import { FakeAiClient } from "../fakes/ai.js";
import { FakeAudioService } from "../fakes/audio.js";
import { FakeMailer } from "../fakes/mailer.js";

export const APP_ORIGIN = "http://localhost:5173";

export interface TestApp {
  app: Express;
  db: Connection;
  config: AppConfig;
  fakes: { mailer: FakeMailer; audio: FakeAudioService; ai: FakeAiClient };
  close(): Promise<void>;
}

export function testConfig(dbName: string): AppConfig {
  return {
    env: "test",
    port: 0,
    logLevel: "silent",
    mongodb: { uri: inject("mongoUri"), dbName },
    http: { allowedOrigins: [APP_ORIGIN], trustProxyHops: 0 },
  };
}

export async function buildTestApp(): Promise<TestApp> {
  const config = testConfig(`test_${randomUUID().replaceAll("-", "")}`);
  const logger = createLogger(config.logLevel);
  const db = await connectDatabase(config.mongodb, config.env);
  await migrateUp(db, config.mongodb);
  return {
    app: createApp({ config, logger, db }),
    db,
    config,
    fakes: { mailer: new FakeMailer(), audio: new FakeAudioService(), ai: new FakeAiClient() },
    async close() {
      if (db.readyState === mongoose.ConnectionStates.connected) {
        await db.dropDatabase();
      }
      await disconnectDatabase(db);
    },
  };
}
