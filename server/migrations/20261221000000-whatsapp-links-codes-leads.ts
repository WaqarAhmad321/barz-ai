import type { Db } from "mongodb";

const NAMESPACE_EXISTS = 48;
const DAY_SECONDS = 24 * 60 * 60;

const COLLECTIONS = {
  whatsapp_links: [
    { key: { user_id: 1 }, name: "user_unique", unique: true },
    { key: { phone: 1 }, name: "phone_unique", unique: true },
  ],
  whatsapp_link_codes: [
    { key: { user_id: 1 }, name: "user_unique", unique: true },
    { key: { code_hash: 1 }, name: "code_hash_unique", unique: true },
    { key: { expires_at: 1 }, name: "expires_ttl", expireAfterSeconds: 0 },
  ],
  whatsapp_leads: [{ key: { phone: 1 }, name: "phone_unique", unique: true }],
  whatsapp_conversations: [
    { key: { phone: 1 }, name: "phone_unique", unique: true },
    { key: { expires_at: 1 }, name: "expires_ttl", expireAfterSeconds: 0 },
  ],
  whatsapp_processed_messages: [
    { key: { message_id: 1 }, name: "message_id_unique", unique: true },
    { key: { created_at: 1 }, name: "created_ttl", expireAfterSeconds: DAY_SECONDS },
  ],
};

export async function up(db: Db): Promise<void> {
  for (const [name, indexes] of Object.entries(COLLECTIONS)) {
    try {
      await db.createCollection(name);
    } catch (error) {
      if (!(error instanceof Error && "code" in error && error.code === NAMESPACE_EXISTS)) {
        throw error;
      }
    }
    await db.collection(name).createIndexes(indexes);
  }
}

export async function down(db: Db): Promise<void> {
  for (const name of Object.keys(COLLECTIONS)) {
    await db
      .collection(name)
      .drop()
      .catch(() => false);
  }
}
