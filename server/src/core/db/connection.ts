import mongoose, { type Connection } from "mongoose";
import type { AppConfig, MongoConfig } from "../config.js";

const SERVER_SELECTION_TIMEOUT_MS = 5_000;
const PING_TIMEOUT_MS = 2_000;

function applyMongooseDefaults(): void {
  mongoose.set("sanitizeFilter", true);
  mongoose.set("strictQuery", "throw");
  mongoose.set("transactionAsyncLocalStorage", true);
}

export async function connectDatabase(
  mongodb: MongoConfig,
  env: AppConfig["env"],
): Promise<Connection> {
  applyMongooseDefaults();
  const buildIndexesOnStartup = env !== "production";
  await mongoose.connect(mongodb.uri, {
    dbName: mongodb.dbName,
    autoIndex: buildIndexesOnStartup,
    autoCreate: buildIndexesOnStartup,
    serverSelectionTimeoutMS: SERVER_SELECTION_TIMEOUT_MS,
  });
  return mongoose.connection;
}

export async function disconnectDatabase(connection: Connection): Promise<void> {
  await connection.close();
}

export async function pingDatabase(connection: Connection): Promise<void> {
  const db = connection.db;
  if (connection.readyState !== mongoose.ConnectionStates.connected || db === undefined) {
    throw new Error(
      `MongoDB connection is not open (ready state ${String(connection.readyState)}).`,
    );
  }
  await db.command({ ping: 1 }, { signal: AbortSignal.timeout(PING_TIMEOUT_MS) });
}
