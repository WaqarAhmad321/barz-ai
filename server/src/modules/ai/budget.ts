import { randomUUID } from "node:crypto";
import mongoose, { type Connection } from "mongoose";
import { AppError } from "../../core/http/errors.js";
import { toOwnerObjectId } from "../../core/db/ids.js";
import { aiModels } from "./ai.model.js";

const MICRO_PER_USD = 1_000_000;
const RESERVATION_MS = 10 * 60 * 1000;
const DAY_MS = 24 * 60 * 60 * 1000;
const USER_ROW_KEEP_DAYS = 400;
const DUPLICATE_KEY = 11000;

export class AiBudgetExceededError extends AppError {
  readonly resetsAt: Date;

  constructor(resetsAt: Date, now: Date) {
    const seconds = Math.max(1, Math.ceil((resetsAt.getTime() - now.getTime()) / 1000));
    super("ai_budget_exceeded", "Today's AI budget is used up. It resets at midnight UTC.", {
      headers: { "Retry-After": String(seconds) },
      extensions: { resets_at: resetsAt.toISOString() },
    });
    this.resetsAt = resetsAt;
  }
}

export class AiPausedError extends AppError {
  constructor() {
    super("ai_paused", "AI is paused for this month across the app. It comes back next month.");
  }
}

export function dayStart(now: Date): Date {
  return new Date(Date.UTC(now.getUTCFullYear(), now.getUTCMonth(), now.getUTCDate()));
}

function monthStart(now: Date): Date {
  return new Date(Date.UTC(now.getUTCFullYear(), now.getUTCMonth(), 1));
}

export function nextReset(now: Date): Date {
  return new Date(dayStart(now).getTime() + DAY_MS);
}

export interface Reservation {
  readonly id: string;
  readonly user_row: Record<string, unknown>;
  readonly global_row: Record<string, unknown>;
}

export function createBudget(db: Connection, caps: { dailyUsd: number; monthlyUsd: number }) {
  const { usage } = aiModels(db);
  const dailyCap = Math.round(caps.dailyUsd * MICRO_PER_USD);
  const monthlyCap = Math.round(caps.monthlyUsd * MICRO_PER_USD);

  function userRow(userId: string, now: Date) {
    return {
      scope: "user" as const,
      owner_id: toOwnerObjectId(userId),
      period: "day" as const,
      period_start: dayStart(now),
    };
  }

  function globalRow(now: Date) {
    return {
      scope: "global" as const,
      owner_id: null,
      period: "month" as const,
      period_start: monthStart(now),
    };
  }

  async function ensure(row: Record<string, unknown>, expiresAt: Date | null): Promise<void> {
    try {
      await usage.updateOne(
        row,
        {
          $setOnInsert: {
            requests: 0,
            cost_micro_usd: 0,
            reservations: [],
            by_kind: {},
            expires_at: expiresAt,
          },
        },
        { upsert: true },
      );
    } catch (error) {
      if (!(error instanceof mongoose.mongo.MongoServerError && error.code === DUPLICATE_KEY)) {
        throw error;
      }
    }
  }

  // Drops expired holds, then holds `micro` only if spend plus every hold stays under the cap.
  async function hold(
    row: Record<string, unknown>,
    cap: number,
    id: string,
    micro: number,
    now: Date,
  ) {
    await usage.updateOne(row, {
      $pull: { reservations: { expires_at: mongoose.trusted({ $lte: now }) } },
    });
    const result = await usage.updateOne(
      {
        ...row,
        $expr: mongoose.trusted({
          $lte: [{ $add: ["$cost_micro_usd", { $sum: "$reservations.micro_usd" }, micro] }, cap],
        }),
      },
      {
        $push: {
          reservations: {
            id,
            micro_usd: micro,
            expires_at: new Date(now.getTime() + RESERVATION_MS),
          },
        },
      },
    );
    return result.modifiedCount === 1;
  }

  async function drop(row: Record<string, unknown>, id: string): Promise<void> {
    await usage.updateOne(row, { $pull: { reservations: { id } } });
  }

  return {
    async reserve(userId: string, micro: number, now: Date): Promise<Reservation> {
      const user = userRow(userId, now);
      const global = globalRow(now);
      await ensure(user, new Date(dayStart(now).getTime() + USER_ROW_KEEP_DAYS * DAY_MS));
      await ensure(global, null);
      const id = randomUUID();
      if (!(await hold(user, dailyCap, id, micro, now))) {
        throw new AiBudgetExceededError(nextReset(now), now);
      }
      if (!(await hold(global, monthlyCap, id, micro, now))) {
        await drop(user, id);
        throw new AiPausedError();
      }
      return { id, user_row: user, global_row: global };
    },

    async settle(reservation: Reservation, kind: string, micro: number): Promise<void> {
      for (const row of [reservation.user_row, reservation.global_row]) {
        await usage.updateOne(row, {
          $pull: { reservations: { id: reservation.id } },
          $inc: {
            requests: 1,
            cost_micro_usd: micro,
            [`by_kind.${kind}.requests`]: 1,
            [`by_kind.${kind}.cost_micro_usd`]: micro,
          },
        });
      }
    },

    async release(reservation: Reservation): Promise<void> {
      await drop(reservation.user_row, reservation.id);
      await drop(reservation.global_row, reservation.id);
    },

    async state(userId: string, now: Date) {
      const [user, global] = await Promise.all([
        usage
          .findOne(userRow(userId, now), { cost_micro_usd: 1 })
          .lean<{ cost_micro_usd: number }>(),
        usage.findOne(globalRow(now), { cost_micro_usd: 1 }).lean<{ cost_micro_usd: number }>(),
      ]);
      const spent = user?.cost_micro_usd ?? 0;
      return {
        used_pct: Math.min(100, Math.round((spent / dailyCap) * 1000) / 10),
        resets_at: nextReset(now).toISOString(),
        paused: (global?.cost_micro_usd ?? 0) >= monthlyCap,
      };
    },

    async deleteAllForUser(userId: string): Promise<void> {
      await usage.deleteMany({ scope: "user", owner_id: toOwnerObjectId(userId) });
    },
  };
}

export type Budget = ReturnType<typeof createBudget>;
