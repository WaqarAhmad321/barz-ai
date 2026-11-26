import type { ClientSession, Connection } from "mongoose";

// Mongoose's transactionAsyncLocalStorage passes the session to every operation inside fn, so
// callers run their writes one after another and keep disk and HTTP work outside.
export function withTransaction<T>(
  db: Connection,
  fn: (session: ClientSession) => Promise<T>,
): Promise<T> {
  return db.transaction(fn);
}
