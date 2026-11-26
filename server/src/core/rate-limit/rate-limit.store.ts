import mongoose, { type Connection } from "mongoose";
import type { Clock } from "../clock.js";
import { rateLimitModel } from "./rate-limit.model.js";
import type { WindowState } from "./window.js";

export interface RateLimitStore {
  hit(id: string, windowMs: number): Promise<WindowState>;
  peek(id: string): Promise<WindowState | null>;
  unhit(id: string): Promise<void>;
  reset(id: string): Promise<void>;
}

export function createRateLimitStore(db: Connection, clock: Clock): RateLimitStore {
  const RateLimit = rateLimitModel(db);
  const live = (now: Date) => mongoose.trusted({ $gt: now });

  return {
    async hit(id, windowMs) {
      const now = clock.now();
      const fresh = { $gt: ["$expires_at", now] };
      // One atomic upsert: a live window counts up, an expired or missing one restarts at 1.
      const row = await RateLimit.findOneAndUpdate(
        { _id: id },
        [
          {
            $set: {
              hits: { $cond: [fresh, { $add: ["$hits", 1] }, 1] },
              expires_at: {
                $cond: [fresh, "$expires_at", new Date(now.getTime() + windowMs)],
              },
            },
          },
        ],
        { upsert: true, returnDocument: "after", updatePipeline: true },
      ).lean<WindowState>();
      return { hits: row.hits, expires_at: row.expires_at };
    },

    async peek(id) {
      const row = await RateLimit.findOne({
        _id: id,
        expires_at: live(clock.now()),
      }).lean<WindowState>();
      return row === null ? null : { hits: row.hits, expires_at: row.expires_at };
    },

    async unhit(id) {
      await RateLimit.updateOne(
        { _id: id, expires_at: live(clock.now()), hits: mongoose.trusted({ $gt: 0 }) },
        { $inc: { hits: -1 } },
      );
    },

    async reset(id) {
      await RateLimit.deleteOne({ _id: id });
    },
  };
}
