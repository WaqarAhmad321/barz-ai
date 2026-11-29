import { readdirSync } from "node:fs";
import { fileURLToPath } from "node:url";
import { describe, expect, it } from "vitest";
import { openDatabase } from "../../src/core/db/connection.js";
import {
  migrateDown,
  migrateRoundTrip,
  migrateUp,
  migrationStatus,
  pendingMigrations,
} from "../../src/core/db/migrations.js";
import { testDatabaseUri, uniqueDatabaseName } from "../support/app.js";

const MIGRATIONS_DIR = fileURLToPath(new URL("../../migrations", import.meta.url));
const ALL = readdirSync(MIGRATIONS_DIR)
  .filter((file) => file.endsWith(".ts"))
  .sort();
const LAST = ALL.at(-1) ?? "";
const SECOND_LAST = ALL.at(-2) ?? "";

describe("J-CORE-11 migrations on a scratch database", () => {
  it("closes the connection cleanly straight after migrating a fresh database", async () => {
    const db = await openDatabase(testDatabaseUri(uniqueDatabaseName()));
    expect(await pendingMigrations(db)).toEqual(ALL);
    expect(await migrateUp(db)).toEqual(ALL);
    const collections = await db.listCollections();
    const names = collections.map((collection) => collection.name);
    expect(names).toContain("jobs");
    expect(names).not.toContain("changelog_lock");
    await db.dropDatabase();
    await db.close();
  });

  it("runs up, down and up again, and reports what is applied", async () => {
    const db = await openDatabase(testDatabaseUri(uniqueDatabaseName()));
    expect(await migrateUp(db)).toEqual(ALL);
    expect(await migrateUp(db)).toEqual([]);
    expect(await migrateDown(db)).toEqual([LAST]);
    expect(await pendingMigrations(db)).toEqual([LAST]);
    expect(await migrateDown(db)).toEqual([SECOND_LAST]);
    expect(await migrateUp(db)).toEqual([SECOND_LAST, LAST]);

    const applied = await migrationStatus(db);
    expect(applied.map((migration) => migration.fileName)).toEqual(ALL);
    expect(await pendingMigrations(db)).toEqual([]);

    await db.dropDatabase();
    await db.close();
  });

  it("round-trips every migration for migrate:check", async () => {
    const db = await openDatabase(testDatabaseUri(uniqueDatabaseName()));
    expect(await migrateRoundTrip(db)).toEqual({
      applied: ALL,
      reverted: [...ALL].reverse(),
      reapplied: ALL,
    });
    expect(await pendingMigrations(db)).toEqual([]);
    await db.dropDatabase();
    await db.close();
  });
});
