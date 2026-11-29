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
  await createCollection(db, "users");
  await db
    .collection("users")
    .createIndexes([
      { key: { email_normalized: 1 }, name: "email_normalized_unique", unique: true },
    ]);

  await createCollection(db, "sessions");
  await db.collection("sessions").createIndexes([
    { key: { token_hash: 1 }, name: "token_hash_unique", unique: true },
    { key: { user_id: 1, last_used_at: -1, _id: -1 }, name: "user_last_used" },
    { key: { expires_at: 1 }, name: "idle_ttl", expireAfterSeconds: 0 },
  ]);

  await createCollection(db, "auth_tokens");
  await db.collection("auth_tokens").createIndexes([
    { key: { token_hash: 1 }, name: "token_hash_unique", unique: true },
    { key: { user_id: 1, purpose: 1 }, name: "user_purpose" },
    { key: { expires_at: 1 }, name: "expiry_ttl", expireAfterSeconds: 0 },
  ]);
}

export async function down(db: Db): Promise<void> {
  for (const name of ["auth_tokens", "sessions", "users"]) {
    await db
      .collection(name)
      .drop()
      .catch(() => false);
  }
}
