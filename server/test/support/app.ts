import { randomBytes, randomUUID } from "node:crypto";
import { mkdtemp, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import type { Express, Request } from "express";
import mongoose, { Types, type Connection } from "mongoose";
import { inject } from "vitest";
import { createApp, type AppHooks, type CoreServices } from "../../src/app.js";
import { parseConfig, type AppConfig } from "../../src/config.js";
import type { Clock } from "../../src/core/clock.js";
import { openDatabase } from "../../src/core/db/connection.js";
import { migrateUp } from "../../src/core/db/migrations.js";
import type { Mailer } from "../../src/core/email/mailer.js";
import { lyricEngineNotWired } from "../../src/core/engine.js";
import type { SessionUser } from "../../src/core/http/session.js";
import { createLogger, type Logger } from "../../src/core/logger.js";
import type { SeedRun } from "../../src/core/seed.js";
import type { DownloadNetwork } from "../../src/core/net/download.js";
import { createDiskStorage } from "../../src/core/storage/storage.js";
import { FakeAiClient } from "../fakes/ai.js";
import { FakeAudioClient } from "../fakes/audio.js";
import { FakeClock } from "../fakes/clock.js";
import { FakeMailer } from "../fakes/mailer.js";

export const APP_ORIGIN = "http://localhost:5173";
export const TEST_AUDIO_TOKEN = "test-only-audio-token-0123456789abcdef";
const SESSION_COOKIE = "test_session";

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

export interface TestUser {
  id: string;
  cookie: string;
}

export interface TestApp {
  app: Express;
  core: CoreServices;
  db: Connection;
  config: AppConfig;
  fakes: TestFakes;
  storageDir: string;
  createUser(options?: { verified?: boolean }): TestUser;
  start(): Promise<void>;
  seed(): Promise<SeedRun>;
  beginShutdown(): void;
  close(): Promise<void>;
}

export interface TestAppOptions {
  logger?: Logger;
  env?: Record<string, string>;
  mailer?: (config: AppConfig, clock: Clock) => Mailer;
  hooks?: Omit<AppHooks, "sessionLoader">;
  sessions?: "harness" | "auth";
  network?: DownloadNetwork;
}

function cookieValue(req: Request): string | null {
  const header = req.headers.cookie ?? "";
  for (const part of header.split(";")) {
    const [name, value] = part.trim().split("=");
    if (name === SESSION_COOKIE && value !== undefined) {
      return value;
    }
  }
  return null;
}

// By default a harness session loader stands in for auth's, and journeys sign in with
// createUser(); `sessions: "auth"` mounts auth's real loader, so journeys sign in through the API.
export async function buildTestApp(options: TestAppOptions = {}): Promise<TestApp> {
  const rootDir = await mkdtemp(join(tmpdir(), "barz-test-"));
  const storageDir = join(rootDir, "storage");
  const config = parseConfig(
    testEnv({
      MONGODB_URI: testDatabaseUri(uniqueDatabaseName()),
      STORAGE_DIR: storageDir,
      MAIL_DIR: join(rootDir, "mail"),
      ...options.env,
    }),
  );
  const db = await openDatabase(config.mongodb.uri);
  await migrateUp(db);
  const fakes: TestFakes = {
    mailer: new FakeMailer(),
    ai: new FakeAiClient(),
    audio: new FakeAudioClient(),
    clock: new FakeClock(),
  };
  const sessions = new Map<string, SessionUser>();
  const useAuthSessions = options.sessions === "auth";
  const app = createApp(
    {
      config,
      logger: options.logger ?? createLogger(config.logLevel),
      db,
      storage: createDiskStorage(storageDir),
      mailer: options.mailer?.(config, fakes.clock) ?? fakes.mailer,
      ai: fakes.ai,
      audio: fakes.audio,
      clock: fakes.clock,
      engine: lyricEngineNotWired,
      ...(options.network === undefined ? {} : { network: options.network }),
    },
    {
      ...options.hooks,
      ...(useAuthSessions
        ? {}
        : {
            sessionLoader: (req: Request) => {
              const token = cookieValue(req);
              return Promise.resolve(token === null ? null : (sessions.get(token) ?? null));
            },
          }),
    },
  );
  return {
    app: app.http,
    core: app.core,
    db,
    config,
    fakes,
    storageDir,
    createUser({ verified = true } = {}) {
      if (useAuthSessions) {
        throw new Error("createUser needs the harness session loader; sign in through the API.");
      }
      const id = new Types.ObjectId().toHexString();
      const token = randomBytes(16).toString("hex");
      sessions.set(token, { id, email_verified: verified });
      return { id, cookie: `${SESSION_COOKIE}=${token}` };
    },
    start: () => app.start(),
    seed: () => app.seed(),
    beginShutdown: () => {
      app.beginShutdown();
    },
    async close() {
      await app.stopJobs(0);
      if (db.readyState === mongoose.ConnectionStates.connected) {
        await db.dropDatabase();
      }
      await db.close();
      await rm(rootDir, { recursive: true, force: true });
    },
  };
}
