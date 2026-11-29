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
  await ensureCollection(db, "songs");
  await ensureCollection(db, "song_versions");
  await db.collection("songs").createIndexes([
    {
      key: { owner_id: 1, archived_at: 1, activity_at: -1, _id: -1 },
      name: "owner_recent",
    },
    {
      key: { owner_id: 1, archived_at: 1, status: 1, activity_at: -1, _id: -1 },
      name: "owner_status_recent",
    },
    {
      key: { owner_id: 1, archived_at: 1, created_at: -1, _id: -1 },
      name: "owner_created",
    },
    {
      key: { owner_id: 1, archived_at: 1, title: 1, _id: 1 },
      name: "owner_title",
      collation: { locale: "en", strength: 2 },
    },
    {
      key: { owner_id: 1, archived_at: 1, progress: -1, _id: -1 },
      name: "owner_progress",
    },
    {
      key: { owner_id: 1, beat_id: 1 },
      name: "owner_beat",
      partialFilterExpression: { beat_id: { $type: "objectId" } },
    },
    { key: { expire_at: 1 }, name: "tombstone_ttl", expireAfterSeconds: 0 },
  ]);
  await db.collection("song_versions").createIndexes([
    { key: { song_id: 1, number: 1 }, name: "song_number_unique", unique: true },
    { key: { owner_id: 1, song_id: 1, number: -1 }, name: "owner_song_number" },
    { key: { owner_id: 1, song_id: 1, created_at: -1, _id: -1 }, name: "owner_song_created" },
    {
      key: { owner_id: 1, song_id: 1, name: 1, pinned_by_take: 1, number: -1 },
      name: "owner_song_retention",
    },
  ]);
}

export async function down(db: Db): Promise<void> {
  await db
    .collection("song_versions")
    .drop()
    .catch(() => false);
  await db
    .collection("songs")
    .drop()
    .catch(() => false);
}
