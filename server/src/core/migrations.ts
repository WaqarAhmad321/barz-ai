import { fileURLToPath } from "node:url";
import { config as migrateConfig, down, status, up, type MigrationStatus } from "migrate-mongo";
import type { Connection } from "mongoose";
import type { MongoConfig } from "../config.js";

const MIGRATIONS_DIR = fileURLToPath(new URL("../../migrations", import.meta.url));
// migrate-mongo builds its lock TTL index without awaiting it, so closing the connection right
// after a run crashes on the dangling operation. Migrations run from one process per deploy.
const LOCK_DISABLED_TTL = 0;

function handles(connection: Connection, mongodb: MongoConfig) {
  migrateConfig.set({
    mongodb: { url: mongodb.uri, databaseName: mongodb.dbName },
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

export async function migrateUp(connection: Connection, mongodb: MongoConfig): Promise<string[]> {
  const { db, client } = handles(connection, mongodb);
  return up(db, client);
}

export async function migrateDown(connection: Connection, mongodb: MongoConfig): Promise<string[]> {
  const { db, client } = handles(connection, mongodb);
  return down(db, client);
}

export async function migrationStatus(
  connection: Connection,
  mongodb: MongoConfig,
): Promise<MigrationStatus[]> {
  const { db } = handles(connection, mongodb);
  return status(db);
}
