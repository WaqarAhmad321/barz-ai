import type { Db } from "mongodb";

const COLLECTION = "takes";

// Takes made before stems existed weren't cleaned from another take.
export async function up(db: Db): Promise<void> {
  await db
    .collection(COLLECTION)
    .updateMany({ cleaned_from: { $exists: false } }, { $set: { cleaned_from: null } });
}

export async function down(db: Db): Promise<void> {
  await db.collection(COLLECTION).updateMany({}, { $unset: { cleaned_from: "" } });
}
