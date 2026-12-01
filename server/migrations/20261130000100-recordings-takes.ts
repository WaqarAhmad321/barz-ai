import type { Db } from "mongodb";

const NAMESPACE_EXISTS = 48;

async function ensureCollection(db: Db, name: string): Promise<void> {
  try {
    await db.createCollection(name);
  } catch (error) {
    if (!(error instanceof Error && "code" in error && error.code === NAMESPACE_EXISTS)) {
      throw error;
    }
  }
}

export async function up(db: Db): Promise<void> {
  await ensureCollection(db, "takes");
  await db.collection("takes").createIndexes([
    { key: { owner_id: 1, song_id: 1, created_at: -1, _id: -1 }, name: "owner_song_recent" },
    { key: { owner_id: 1, created_at: -1, _id: -1 }, name: "owner_recent" },
    {
      key: { owner_id: 1, song_id: 1, role: 1, created_at: -1, _id: -1 },
      name: "owner_song_role_recent",
    },
    { key: { song_id: 1, take_number: 1 }, name: "song_take_number", unique: true },
    {
      key: { owner_id: 1, song_id: 1, role: 1 },
      name: "one_best_per_role",
      unique: true,
      partialFilterExpression: { is_best: true },
    },
    { key: { owner_id: 1, beat_id: 1 }, name: "owner_beat" },
    {
      key: { owner_id: 1, idempotency_key: 1 },
      name: "owner_idempotency_key",
      unique: true,
      partialFilterExpression: { idempotency_key: { $type: "string" } },
    },
  ]);
}

export async function down(db: Db): Promise<void> {
  await db
    .collection("takes")
    .drop()
    .catch(() => false);
}
