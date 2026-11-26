import { isDeepStrictEqual } from "node:util";
import mongoose, { type Connection } from "mongoose";

const NAMESPACE_NOT_FOUND = 26;

interface ExistingIndex {
  key: Record<string, unknown>;
  unique?: boolean;
  partialFilterExpression?: Record<string, unknown>;
  expireAfterSeconds?: number;
}

interface IndexedCollection {
  indexes(): Promise<ExistingIndex[]>;
}

async function existingIndexes(collection: IndexedCollection): Promise<ExistingIndex[]> {
  try {
    return await collection.indexes();
  } catch (error) {
    if (error instanceof mongoose.mongo.MongoServerError && error.code === NAMESPACE_NOT_FOUND) {
      return [];
    }
    throw error;
  }
}

interface DeclaredIndex {
  fields: unknown;
  unique: unknown;
  partialFilterExpression: unknown;
  expireAfterSeconds: unknown;
}

function matches(index: ExistingIndex, declared: DeclaredIndex): boolean {
  return (
    isDeepStrictEqual(index.key, declared.fields) &&
    (index.unique ?? false) === (declared.unique ?? false) &&
    isDeepStrictEqual(index.partialFilterExpression, declared.partialFilterExpression) &&
    index.expireAfterSeconds === declared.expireAfterSeconds
  );
}

// Every index a model declares exists with the same key, uniqueness, partial filter and TTL.
export async function indexesMissingFromDatabase(db: Connection): Promise<string[]> {
  const missing: string[] = [];
  for (const model of Object.values(db.models)) {
    const existing = await existingIndexes(model.collection);
    for (const [fields, options] of model.schema.indexes()) {
      const declared = {
        fields,
        unique: options.unique,
        partialFilterExpression: options.partialFilterExpression,
        expireAfterSeconds: options.expireAfterSeconds,
      };
      if (!existing.some((index) => matches(index, declared))) {
        missing.push(`${model.collection.collectionName} ${JSON.stringify(fields)}`);
      }
    }
  }
  return missing;
}
