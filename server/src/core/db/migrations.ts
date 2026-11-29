import { fileURLToPath } from "node:url";
import { config as migrateConfig, down, status, up, type MigrationStatus } from "migrate-mongo";
import type { Connection } from "mongoose";

const MIGRATIONS_DIR = fileURLToPath(new URL("../../../migrations", import.meta.url));
// migrate-mongo builds its lock TTL index without awaiting it, so closing the connection right
// after a run crashes on the dangling operation. Migrations run from one process per deploy.
const LOCK_DISABLED_TTL = 0;

function handles(connection: Connection) {
  migrateConfig.set({
    migrationsDir: MIGRATIONS_DIR,
    changelogCollectionName: "changelog",
    lockCollectionName: "changelog_lock",
    lockTtl: LOCK_DISABLED_TTL,
    migrationFileExtension: ".ts",
    useFileHash: false,
    moduleSystem: "esm",
  });
  const db = connection.db;
  if (db === undefined) {
    throw new Error("Connect to MongoDB before running migrations.");
  }
  return { db, client: connection.getClient() };
}

export async function migrateUp(connection: Connection): Promise<string[]> {
  const { db, client } = handles(connection);
  return up(db, client);
}

export async function migrateDown(connection: Connection): Promise<string[]> {
  const { db, client } = handles(connection);
  return down(db, client);
}

export async function migrationStatus(connection: Connection): Promise<MigrationStatus[]> {
  const { db } = handles(connection);
  return status(db);
}

export async function pendingMigrations(connection: Connection): Promise<string[]> {
  const migrations = await migrationStatus(connection);
  return migrations
    .filter((migration) => migration.appliedAt === "PENDING")
    .map((migration) => migration.fileName);
}

export interface MigrationRoundTrip {
  applied: string[];
  reverted: string[];
  reapplied: string[];
}

// Up, every down, then up again: proves each migration reverses cleanly and can run again.
export async function migrateRoundTrip(connection: Connection): Promise<MigrationRoundTrip> {
  const applied = await migrateUp(connection);
  const reverted: string[] = [];
  let step = await migrateDown(connection);
  while (step.length > 0) {
    reverted.push(...step);
    step = await migrateDown(connection);
  }
  return { applied, reverted, reapplied: await migrateUp(connection) };
}
