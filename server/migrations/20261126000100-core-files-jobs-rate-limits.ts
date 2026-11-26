import type { Db } from "mongodb";

const NAMESPACE_EXISTS = 48;

async function createCollection(db: Db, name: string): Promise<void> {
  try {
    await db.createCollection(name);
  } catch (error) {
    if (!(error instanceof Error && "code" in error && error.code === NAMESPACE_EXISTS)) {
      throw error;
    }
  }
}

export async function up(db: Db): Promise<void> {
  await createCollection(db, "files");
  await db.collection("files").createIndexes([
    { key: { storage_key: 1 }, name: "storage_key_unique", unique: true },
    { key: { owner_id: 1, created_at: -1 }, name: "owner_created" },
  ]);

  await createCollection(db, "jobs");
  await db.collection("jobs").createIndexes([
    { key: { status: 1, type: 1, run_at: 1 }, name: "claim" },
    { key: { status: 1, locked_until: 1 }, name: "stuck_sweep" },
    { key: { owner_id: 1, type: 1, status: 1 }, name: "owner_type_status" },
    {
      key: { dedupe_key: 1 },
      name: "dedupe_key_unique",
      unique: true,
      partialFilterExpression: { dedupe_key: { $type: "string" } },
    },
    { key: { expire_at: 1 }, name: "retention_ttl", expireAfterSeconds: 0 },
  ]);

  await createCollection(db, "rate_limits");
  await db
    .collection("rate_limits")
    .createIndexes([{ key: { expires_at: 1 }, name: "window_ttl", expireAfterSeconds: 0 }]);
}

export async function down(db: Db): Promise<void> {
  await db
    .collection("rate_limits")
    .drop()
    .catch(() => false);
  await db
    .collection("jobs")
    .drop()
    .catch(() => false);
  await db
    .collection("files")
    .drop()
    .catch(() => false);
}
