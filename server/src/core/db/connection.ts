import { setTimeout as sleep } from "node:timers/promises";
import mongoose, { type Connection } from "mongoose";

const SERVER_SELECTION_TIMEOUT_MS = 5_000;
const PING_TIMEOUT_MS = 2_000;
export const STARTUP_CONNECT_RETRY_MS = 30_000;
const CONNECT_RETRY_DELAY_MS = 1_000;

// Indexes and collections come only from migrations, in every environment.
function applyMongooseGlobals(): void {
  mongoose.set("sanitizeFilter", true);
  mongoose.set("strictQuery", "throw");
  mongoose.set("transactionAsyncLocalStorage", true);
  mongoose.set("autoIndex", false);
  mongoose.set("autoCreate", false);
}

export async function openDatabase(
  uri: string,
  serverSelectionTimeoutMS = SERVER_SELECTION_TIMEOUT_MS,
): Promise<Connection> {
  applyMongooseGlobals();
  const connection = mongoose.createConnection(uri, {
    autoIndex: false,
    autoCreate: false,
    serverSelectionTimeoutMS,
  });
  try {
    return await connection.asPromise();
  } catch (error) {
    await connection.close();
    throw error;
  }
}

export interface RetryOptions {
  retryForMs: number;
  retryDelayMs?: number;
  onRetry?: (attempt: number, error: unknown) => void;
}

export async function openDatabaseWithRetry(
  uri: string,
  options: RetryOptions,
): Promise<Connection> {
  const deadline = Date.now() + options.retryForMs;
  for (let attempt = 1; ; attempt += 1) {
    const remainingMs = deadline - Date.now();
    try {
      return await openDatabase(
        uri,
        Math.max(1, Math.min(SERVER_SELECTION_TIMEOUT_MS, remainingMs)),
      );
    } catch (error) {
      if (Date.now() + (options.retryDelayMs ?? CONNECT_RETRY_DELAY_MS) >= deadline) {
        throw error;
      }
      options.onRetry?.(attempt, error);
      await sleep(options.retryDelayMs ?? CONNECT_RETRY_DELAY_MS);
    }
  }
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
