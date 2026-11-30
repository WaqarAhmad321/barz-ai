import type { Db } from "mongodb";

const NAMESPACE_EXISTS = 48;
const CASE_INSENSITIVE = { locale: "en", strength: 2 } as const;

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
  for (const name of ["analyses", "beats"]) {
    await ensureCollection(db, name);
  }
  await db.collection("analyses").createIndexes([
    {
      key: { owner_id: 1, "subject.kind": 1, "subject.id": 1, created_at: -1 },
      name: "owner_subject_recent",
    },
    { key: { owner_id: 1, song_id: 1 }, name: "owner_song" },
    { key: { job_id: 1 }, name: "job" },
  ]);
  await db.collection("beats").createIndexes([
    {
      key: { owner_id: 1, archived_at: 1, created_at: -1, _id: -1 },
      name: "owner_archived_recent",
    },
    { key: { owner_id: 1, bpm: 1, _id: 1 }, name: "owner_bpm" },
    { key: { owner_id: 1, title: 1, _id: 1 }, name: "owner_title", collation: CASE_INSENSITIVE },
    { key: { owner_id: 1, duration_ms: 1, _id: 1 }, name: "owner_duration" },
    { key: { owner_id: 1, last_used_at: -1, _id: -1 }, name: "owner_last_used" },
    { key: { owner_id: 1, moods: 1 }, name: "owner_moods" },
    { key: { owner_id: 1, genres: 1 }, name: "owner_genres" },
    { key: { owner_id: 1, custom_tags: 1 }, name: "owner_custom_tags" },
    { key: { owner_id: 1, content_sha256: 1 }, name: "owner_sha_unique", unique: true },
  ]);
}

export async function down(db: Db): Promise<void> {
  for (const name of ["beats", "analyses"]) {
    await db
      .collection(name)
      .drop()
      .catch(() => false);
  }
}
