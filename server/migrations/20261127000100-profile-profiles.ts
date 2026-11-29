import type { Db } from "mongodb";

const NAMESPACE_EXISTS = 48;

export async function up(db: Db): Promise<void> {
  try {
    await db.createCollection("profiles");
  } catch (error) {
    if (!(error instanceof Error && "code" in error && error.code === NAMESPACE_EXISTS)) {
      throw error;
    }
  }
  await db
    .collection("profiles")
    .createIndexes([{ key: { user_id: 1 }, name: "user_unique", unique: true }]);
}

export async function down(db: Db): Promise<void> {
  await db
    .collection("profiles")
    .drop()
    .catch(() => false);
}
