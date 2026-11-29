import { mkdtemp, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { readinessStatus } from "@barz/shared";
import { openDatabase } from "../../src/core/db/connection.js";
import { migrateUp } from "../../src/core/db/migrations.js";
import { testDatabaseUri, testEnv, uniqueDatabaseName } from "../support/app.js";
import { freePort, startServerProcess } from "../support/server-process.js";

const STARTUP_TIMEOUT_MS = 20_000;

let storageDir: string;

beforeAll(async () => {
  storageDir = await mkdtemp(join(tmpdir(), "barz-storage-"));
});

afterAll(async () => {
  await rm(storageDir, { recursive: true, force: true });
});

async function serverEnv(dbName: string): Promise<Record<string, string>> {
  return testEnv({
    MONGODB_URI: testDatabaseUri(dbName),
    STORAGE_DIR: join(storageDir, "storage"),
    LOG_LEVEL: "info",
    PORT: String(await freePort()),
    SHUTDOWN_TIMEOUT_MS: "5000",
  });
}

describe("server startup and shutdown (real process)", () => {
  it(
    "refuses to start while a migration is pending, naming the file (J-CORE-11)",
    async () => {
      const server = startServerProcess(await serverEnv(uniqueDatabaseName()));
      expect(await server.exited).toBe(1);
      expect(server.output()).toContain("20261126000000-core-baseline.ts");
      expect(server.output()).toContain("migrate up");
    },
    STARTUP_TIMEOUT_MS,
  );

  it.each([
    ["AI_PROVIDER", { AI_PROVIDER: "stub" }],
    ["AUDIO_FAULT_INJECTION", { AI_PROVIDER: "anthropic", AUDIO_FAULT_INJECTION: "true" }],
  ])(
    "refuses %s meant for tests in production, exiting 1 (J-CORE-15)",
    async (variable, overrides) => {
      const env = await serverEnv(uniqueDatabaseName());
      const server = startServerProcess({
        ...env,
        NODE_ENV: "production",
        APP_ORIGIN: "https://app.barz.example",
        ...overrides,
      });
      expect(await server.exited).toBe(1);
      expect(server.output()).toContain(variable);
      expect(server.output()).not.toContain(env.AUDIO_SERVICE_TOKEN ?? "missing token");
    },
    STARTUP_TIMEOUT_MS,
  );

  it(
    "seeds a migrated development database and refuses production",
    async () => {
      const dbName = uniqueDatabaseName();
      const db = await openDatabase(testDatabaseUri(dbName));
      await migrateUp(db);
      const env = await serverEnv(dbName);
      const seeded = startServerProcess({ ...env, NODE_ENV: "development" }, "src/seed.ts");
      expect(await seeded.exited).toBe(0);
      expect(seeded.output()).toContain("demo data seeded");
      expect(seeded.output()).toMatch(/"seeders":\s*\[\s*"auth",\s*"profile",\s*"songs"\s*\]/);
      expect(seeded.output()).toMatch(/"song_id":"[0-9a-f]{24}"/);

      const refused = startServerProcess(
        {
          ...env,
          NODE_ENV: "production",
          APP_ORIGIN: "https://app.barz.example",
          AI_PROVIDER: "anthropic",
        },
        "src/seed.ts",
      );
      expect(await refused.exited).toBe(1);
      expect(refused.output()).toContain("refuses to run with NODE_ENV=production");
      await db.dropDatabase();
      await db.close();
    },
    STARTUP_TIMEOUT_MS,
  );

  it(
    "serves, answers readiness, then exits 0 on SIGTERM (J-CORE-13)",
    async () => {
      const dbName = uniqueDatabaseName();
      const db = await openDatabase(testDatabaseUri(dbName));
      await migrateUp(db);
      const env = await serverEnv(dbName);
      const server = startServerProcess(env);
      await server.waitForOutput("api listening", STARTUP_TIMEOUT_MS);

      const response = await fetch(`http://127.0.0.1:${env.PORT ?? ""}/api/v1/health/ready`);
      expect(response.status).toBe(200);
      expect(readinessStatus.parse(await response.json())).toMatchObject({
        status: "degraded",
        checks: { database: "ok", migrations: "ok", audio_service: "fail" },
      });

      server.signal("SIGTERM");
      expect(await server.exited).toBe(0);
      expect(server.output()).toContain("shutdown complete");
      await db.dropDatabase();
      await db.close();
    },
    STARTUP_TIMEOUT_MS,
  );
});
