import { randomUUID } from "node:crypto";
import { describe, expect, it } from "vitest";
import { connectDatabase, disconnectDatabase } from "../../src/core/db.js";
import { migrateDown, migrateUp, migrationStatus } from "../../src/core/migrations.js";
import { testConfig } from "../helpers/app.js";

const BASELINE = "20261126000000-baseline.ts";
const { mongodb, env } = testConfig(`test_${randomUUID().replaceAll("-", "")}`);

describe("migrations", () => {
  it("closes the connection cleanly straight after migrating a fresh database", async () => {
    const db = await connectDatabase(mongodb, env);
    expect(await migrateUp(db, mongodb)).toEqual([BASELINE]);
    const collections = await db.listCollections();
    expect(collections.map((collection) => collection.name)).not.toContain("changelog_lock");
    await disconnectDatabase(db);
  });

  it("run down and up again, and report what is applied", async () => {
    const db = await connectDatabase(mongodb, env);
    expect(await migrateUp(db, mongodb)).toEqual([]);
    expect(await migrateDown(db, mongodb)).toEqual([BASELINE]);
    expect(await migrateUp(db, mongodb)).toEqual([BASELINE]);

    const applied = await migrationStatus(db, mongodb);
    expect(applied.map((migration) => migration.fileName)).toEqual([BASELINE]);
    expect(applied.every((migration) => migration.appliedAt !== "PENDING")).toBe(true);

    await db.dropDatabase();
    await disconnectDatabase(db);
  });
});
