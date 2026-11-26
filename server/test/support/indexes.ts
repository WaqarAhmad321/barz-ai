import { isDeepStrictEqual } from "node:util";
import mongoose, { type Connection } from "mongoose";

const NAMESPACE_NOT_FOUND = 26;

interface IndexedCollection {
  indexes(): Promise<{ key: Record<string, unknown>; unique?: boolean }[]>;
}

async function existingIndexes(collection: IndexedCollection) {
  try {
    return await collection.indexes();
  } catch (error) {
    if (error instanceof mongoose.mongo.MongoServerError && error.code === NAMESPACE_NOT_FOUND) {
      return [];
    }
    throw error;
  }
}

export async function indexesMissingFromDatabase(db: Connection): Promise<string[]> {
  const missing: string[] = [];
  for (const model of Object.values(db.models)) {
    const existing = await existingIndexes(model.collection);
    for (const [fields, options] of model.schema.indexes()) {
      const found = existing.some(
        (index) =>
          isDeepStrictEqual(index.key, fields) &&
          (index.unique ?? false) === (options.unique ?? false),
      );
      if (!found) {
        missing.push(`${model.collection.collectionName} ${JSON.stringify(fields)}`);
      }
    }
  }
  return missing;
}
