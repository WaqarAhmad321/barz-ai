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
  await ensureCollection(db, "mixes");
  await db.collection("mixes").createIndexes([
    { key: { owner_id: 1, song_id: 1 }, name: "owner_song", unique: true },
    { key: { owner_id: 1, "tracks.take_id": 1 }, name: "owner_track_take" },
  ]);
  await ensureCollection(db, "renders");
  const inHistory = { in_history: true };
  await db.collection("renders").createIndexes([
    { key: { owner_id: 1, settings_hash: 1 }, name: "owner_settings_hash", unique: true },
    {
      key: { owner_id: 1, song_id: 1, kind: 1, created_at: -1, _id: -1 },
      name: "owner_song_kind_recent",
    },
    {
      key: { owner_id: 1, song_id: 1, finished_at: -1, _id: -1 },
      name: "owner_song_history",
      partialFilterExpression: inHistory,
    },
    {
      key: { owner_id: 1, finished_at: -1, _id: -1 },
      name: "owner_history",
      partialFilterExpression: inHistory,
    },
    { key: { owner_id: 1, beat_id: 1 }, name: "owner_beat", partialFilterExpression: inHistory },
    {
      key: { expires_at: 1 },
      name: "expires_at",
      partialFilterExpression: { expires_at: { $type: "date" } },
    },
    { key: { owner_id: 1, last_used_at: 1 }, name: "owner_last_used" },
    { key: { owner_id: 1, take_id: 1 }, name: "owner_take" },
  ]);
}

export async function down(db: Db): Promise<void> {
  for (const name of ["renders", "mixes"]) {
    await db
      .collection(name)
      .drop()
      .catch(() => false);
  }
}
