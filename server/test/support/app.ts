import { randomUUID } from "node:crypto";
import { mkdtemp, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import type { Express } from "express";
import mongoose, { type Connection } from "mongoose";
import { inject } from "vitest";
import { createApp } from "../../src/app.js";
import { parseConfig, type AppConfig } from "../../src/config.js";
import { openDatabase } from "../../src/core/db/connection.js";
import { migrateUp } from "../../src/core/db/migrations.js";
import { lyricEngineNotWired } from "../../src/core/engine.js";
import { createLogger, type Logger } from "../../src/core/logger.js";
import { createDiskStorage } from "../../src/core/storage.js";
import { FakeAiClient } from "../fakes/ai.js";
import { FakeAudioClient } from "../fakes/audio.js";
import { FakeClock } from "../fakes/clock.js";
import { FakeMailer } from "../fakes/mailer.js";

export const APP_ORIGIN = "http://localhost:5173";
const TEST_AUDIO_TOKEN = "test-only-audio-token-0123456789abcdef";

export function uniqueDatabaseName(): string {
  return `test_${randomUUID().replaceAll("-", "")}`;
}

export function testDatabaseUri(dbName: string): string {
  const url = new URL(inject("mongoUri"));
  url.pathname = `/${dbName}`;
  return url.toString();
}

export function testEnv(overrides: Record<string, string>): Record<string, string> {
  return {
    NODE_ENV: "test",
    APP_ORIGIN,
    MAIL_FROM: "BARZ AI <no-reply@barz.test>",
    AI_PROVIDER: "stub",
    AUDIO_SERVICE_URL: "http://127.0.0.1:9",
    AUDIO_SERVICE_TOKEN: TEST_AUDIO_TOKEN,
    ...overrides,
  };
}

export interface TestFakes {
  mailer: FakeMailer;
  ai: FakeAiClient;
  audio: FakeAudioClient;
  clock: FakeClock;
}

export interface TestApp {
  app: Express;
  db: Connection;
  config: AppConfig;
  fakes: TestFakes;
  storageDir: string;
  beginShutdown(): void;
  close(): Promise<void>;
}

export interface TestAppOptions {
  logger?: Logger;
}

export async function buildTestApp(options: TestAppOptions = {}): Promise<TestApp> {
  const storageDir = await mkdtemp(join(tmpdir(), "barz-storage-"));
  const config = parseConfig(
    testEnv({ MONGODB_URI: testDatabaseUri(uniqueDatabaseName()), STORAGE_DIR: storageDir }),
  );
  const db = await openDatabase(config.mongodb.uri);
  await migrateUp(db);
  const fakes: TestFakes = {
    mailer: new FakeMailer(),
    ai: new FakeAiClient(),
    audio: new FakeAudioClient(),
    clock: new FakeClock(),
  };
  const app = createApp({
    config,
    logger: options.logger ?? createLogger(config.logLevel),
    db,
    storage: createDiskStorage(storageDir),
    ...fakes,
    engine: lyricEngineNotWired,
  });
  return {
    app: app.http,
    db,
    config,
    fakes,
    storageDir,
    beginShutdown: () => {
      app.beginShutdown();
    },
    async close() {
      if (db.readyState === mongoose.ConnectionStates.connected) {
        await db.dropDatabase();
      }
      await db.close();
      await rm(storageDir, { recursive: true, force: true });
    },
  };
}
