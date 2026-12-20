import type { Db } from "mongodb";

const COLLECTION = "beats";

// Beats uploaded before imports existed came through the upload form.
export async function up(db: Db): Promise<void> {
  await db
    .collection(COLLECTION)
    .updateMany(
      { import_source: { $exists: false } },
      { $set: { import_source: "upload", import_notify: null } },
    );
}

export async function down(db: Db): Promise<void> {
  await db
    .collection(COLLECTION)
    .updateMany({}, { $unset: { import_source: "", import_notify: "" } });
}
