import type { Db } from "mongodb";

const NAMESPACE_EXISTS = 48;
const COLLECTION = "mix_user_presets";

export async function up(db: Db): Promise<void> {
  try {
    await db.createCollection(COLLECTION);
  } catch (error) {
    if (!(error instanceof Error && "code" in error && error.code === NAMESPACE_EXISTS)) {
      throw error;
    }
  }
  await db
    .collection(COLLECTION)
    .createIndexes([{ key: { owner_id: 1, created_at: -1, _id: -1 }, name: "owner_recent" }]);
}

export async function down(db: Db): Promise<void> {
  await db
    .collection(COLLECTION)
    .drop()
    .catch(() => false);
}
