import type { ClientSession } from "mongoose";

// Mongoose's option types differ on null versus undefined, so a missing session is left out.
export function inSession(session?: ClientSession): { session?: ClientSession } {
  return session === undefined ? {} : { session };
}
