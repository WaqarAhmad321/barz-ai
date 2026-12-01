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
  for (const name of ["chat_messages", "suggestions", "ai_usage"]) {
    await ensureCollection(db, name);
  }
  await db.collection("chat_messages").createIndexes([
    { key: { owner_id: 1, song_id: 1, _id: -1 }, name: "owner_song_recent" },
    { key: { owner_id: 1, song_id: 1, role: 1, _id: -1 }, name: "owner_song_role" },
    {
      key: { song_id: 1 },
      name: "one_streaming_reply_per_song",
      unique: true,
      partialFilterExpression: { status: "streaming" },
    },
  ]);
  await db.collection("suggestions").createIndexes([
    { key: { owner_id: 1, song_id: 1, _id: -1 }, name: "owner_song_recent" },
    { key: { owner_id: 1, song_id: 1, status: 1, _id: -1 }, name: "owner_song_status" },
    {
      key: { owner_id: 1, song_id: 1, decided_at: -1, _id: -1 },
      name: "owner_song_decided",
      partialFilterExpression: { decided_at: { $type: "date" } },
    },
    { key: { owner_id: 1, status: 1, decided_at: -1, _id: -1 }, name: "owner_status_decided" },
  ]);
  await db.collection("ai_usage").createIndexes([
    {
      key: { scope: 1, owner_id: 1, period: 1, period_start: 1 },
      name: "scope_period_unique",
      unique: true,
    },
    { key: { expires_at: 1 }, name: "usage_ttl", expireAfterSeconds: 0 },
  ]);
}

export async function down(db: Db): Promise<void> {
  for (const name of ["ai_usage", "suggestions", "chat_messages"]) {
    await db
      .collection(name)
      .drop()
      .catch(() => false);
  }
}
