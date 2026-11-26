import mongoose, { type Connection, type Types } from "mongoose";
import { toObjectIdOrNull, toOwnerObjectId } from "../../core/db/ids.js";
import { authModels, type TokenPurpose, type UserStatus } from "./auth.model.js";
import type { SessionTimes } from "./session-expiry.js";

const DUPLICATE_KEY = 11000;

export interface UserRecord {
  id: string;
  email: string;
  email_normalized: string;
  email_verified_at: Date | null;
  status: UserStatus;
  created_at: Date;
}

export interface UserWithHash extends UserRecord {
  password_hash: string;
}

export interface NewUser {
  email: string;
  email_normalized: string;
  password_hash: string;
  email_verified_at: Date | null;
  now: Date;
}

export interface ResolvedSession {
  session_id: string;
  user_id: string;
  email_verified: boolean;
  last_used_at: Date;
  absolute_expires_at: Date;
}

export interface SessionRecord extends SessionTimes {
  id: string;
  device_label: string;
}

export interface NewSession extends SessionTimes {
  user_id: string;
  token_hash: string;
  user_agent: string;
  device_label: string;
}

export interface SessionCursor {
  last_used_at: Date;
  id: string;
}

interface UserRow {
  _id: Types.ObjectId;
  email: string;
  email_normalized: string;
  email_verified_at: Date | null;
  status: UserStatus;
  created_at: Date;
  password_hash?: string;
}

interface SessionRow extends SessionTimes {
  _id: Types.ObjectId;
  device_label: string;
}

const live = (now: Date) => mongoose.trusted({ $gt: now });

function toUser(row: UserRow): UserRecord {
  return {
    id: row._id.toHexString(),
    email: row.email,
    email_normalized: row.email_normalized,
    email_verified_at: row.email_verified_at,
    status: row.status,
    created_at: row.created_at,
  };
}

function toSession(row: SessionRow): SessionRecord {
  return {
    id: row._id.toHexString(),
    device_label: row.device_label,
    created_at: row.created_at,
    last_used_at: row.last_used_at,
    expires_at: row.expires_at,
    absolute_expires_at: row.absolute_expires_at,
  };
}

export function isDuplicateKeyError(error: unknown): boolean {
  return error instanceof mongoose.mongo.MongoServerError && error.code === DUPLICATE_KEY;
}

export function createAuthRepository(db: Connection) {
  const { users, sessions, authTokens } = authModels(db);

  const userRepository = {
    async findByEmail(emailNormalized: string): Promise<UserWithHash | null> {
      const row = await users
        .findOne({ email_normalized: emailNormalized })
        .select("+password_hash")
        .lean<UserRow>();
      return row === null ? null : { ...toUser(row), password_hash: row.password_hash ?? "" };
    },

    async findById(userId: string): Promise<UserRecord | null> {
      const id = toObjectIdOrNull(userId);
      if (id === null) {
        return null;
      }
      const row = await users.findById(id).lean<UserRow>();
      return row === null ? null : toUser(row);
    },

    async findByIdWithHash(userId: string): Promise<UserWithHash | null> {
      const row = await users
        .findById(toOwnerObjectId(userId))
        .select("+password_hash")
        .lean<UserRow>();
      return row === null ? null : { ...toUser(row), password_hash: row.password_hash ?? "" };
    },

    async insert(user: NewUser): Promise<UserRecord> {
      const row = await new users({
        email: user.email,
        email_normalized: user.email_normalized,
        password_hash: user.password_hash,
        email_verified_at: user.email_verified_at,
        password_changed_at: user.now,
        created_at: user.now,
        updated_at: user.now,
      }).save();
      return toUser(row.toObject<UserRow>());
    },

    async markVerified(userId: string, now: Date): Promise<boolean> {
      const result = await users.updateOne(
        { _id: toOwnerObjectId(userId), status: "active", email_verified_at: null },
        { $set: { email_verified_at: now, updated_at: now } },
      );
      return result.modifiedCount === 1;
    },

    async recordSignIn(userId: string, now: Date, upgradedHash: string | null): Promise<void> {
      await users.updateOne(
        { _id: toOwnerObjectId(userId) },
        {
          $set: {
            last_login_at: now,
            updated_at: now,
            ...(upgradedHash === null ? {} : { password_hash: upgradedHash }),
          },
        },
      );
    },

    async setPassword(
      userId: string,
      passwordHash: string,
      now: Date,
      options: { mark_verified: boolean },
    ): Promise<void> {
      const id = toOwnerObjectId(userId);
      await users.updateOne(
        { _id: id },
        { $set: { password_hash: passwordHash, password_changed_at: now, updated_at: now } },
      );
      if (options.mark_verified) {
        await users.updateOne(
          { _id: id, email_verified_at: null },
          { $set: { email_verified_at: now } },
        );
      }
    },

    async markDeleting(userId: string, now: Date): Promise<void> {
      await users.updateOne(
        { _id: toOwnerObjectId(userId) },
        { $set: { status: "deleting", deletion_requested_at: now, updated_at: now } },
      );
    },

    async deleteById(userId: string): Promise<void> {
      await users.deleteOne({ _id: toOwnerObjectId(userId) });
    },
  };

  const sessionRepository = {
    async insert(session: NewSession): Promise<string> {
      const row = await new sessions({
        user_id: toOwnerObjectId(session.user_id),
        token_hash: session.token_hash,
        user_agent: session.user_agent,
        device_label: session.device_label,
        created_at: session.created_at,
        last_used_at: session.last_used_at,
        expires_at: session.expires_at,
        absolute_expires_at: session.absolute_expires_at,
      }).save();
      return row._id.toHexString();
    },

    // One aggregation finds the session and its user; a deleting or missing user means no session.
    async resolve(tokenHash: string, now: Date): Promise<ResolvedSession | null> {
      const [row] = await sessions.aggregate<{
        _id: Types.ObjectId;
        user_id: Types.ObjectId;
        last_used_at: Date;
        absolute_expires_at: Date;
        user: { email_verified_at: Date | null };
      }>([
        {
          $match: {
            token_hash: tokenHash,
            expires_at: { $gt: now },
            absolute_expires_at: { $gt: now },
          },
        },
        { $limit: 1 },
        {
          $lookup: {
            from: "users",
            localField: "user_id",
            foreignField: "_id",
            as: "user",
            pipeline: [{ $match: { status: "active" } }, { $project: { email_verified_at: 1 } }],
          },
        },
        { $unwind: "$user" },
        { $project: { user_id: 1, last_used_at: 1, absolute_expires_at: 1, user: 1 } },
      ]);
      if (row === undefined) {
        return null;
      }
      return {
        session_id: row._id.toHexString(),
        user_id: row.user_id.toHexString(),
        email_verified: row.user.email_verified_at !== null,
        last_used_at: row.last_used_at,
        absolute_expires_at: row.absolute_expires_at,
      };
    },

    async touch(sessionId: string, now: Date, expiresAt: Date): Promise<void> {
      await sessions.updateOne(
        { _id: toOwnerObjectId(sessionId) },
        { $set: { last_used_at: now, expires_at: expiresAt } },
      );
    },

    async deleteByTokenHash(tokenHash: string): Promise<void> {
      await sessions.deleteOne({ token_hash: tokenHash });
    },

    async deleteOne(userId: string, sessionId: string): Promise<boolean> {
      const result = await sessions.deleteOne({
        _id: toOwnerObjectId(sessionId),
        user_id: toOwnerObjectId(userId),
      });
      return result.deletedCount === 1;
    },

    async deleteAllForUser(userId: string): Promise<void> {
      await sessions.deleteMany({ user_id: toOwnerObjectId(userId) });
    },

    async keepNewest(userId: string, keep: number): Promise<void> {
      const stale = await sessions
        .find({ user_id: toOwnerObjectId(userId) })
        .sort({ last_used_at: -1, _id: -1 })
        .skip(keep)
        .select("_id")
        .lean<{ _id: Types.ObjectId }[]>();
      if (stale.length > 0) {
        await sessions.deleteMany({ _id: mongoose.trusted({ $in: stale.map((row) => row._id) }) });
      }
    },

    async listPage(
      userId: string,
      now: Date,
      limit: number,
      after: SessionCursor | null,
    ): Promise<SessionRecord[]> {
      const owner = toOwnerObjectId(userId);
      const afterFilter =
        after === null
          ? {}
          : {
              $or: [
                { last_used_at: mongoose.trusted({ $lt: after.last_used_at }) },
                {
                  last_used_at: after.last_used_at,
                  _id: mongoose.trusted({ $lt: toOwnerObjectId(after.id) }),
                },
              ],
            };
      const rows = await sessions
        .find({
          user_id: owner,
          expires_at: live(now),
          absolute_expires_at: live(now),
          ...afterFilter,
        })
        .sort({ last_used_at: -1, _id: -1 })
        .limit(limit)
        .lean<SessionRow[]>();
      return rows.map(toSession);
    },
  };

  const tokenRepository = {
    // Only the newest link of a purpose works.
    async replace(
      userId: string,
      purpose: TokenPurpose,
      tokenHash: string,
      now: Date,
      expiresAt: Date,
    ): Promise<void> {
      const owner = toOwnerObjectId(userId);
      await authTokens.deleteMany({ user_id: owner, purpose });
      await new authTokens({
        user_id: owner,
        purpose,
        token_hash: tokenHash,
        expires_at: expiresAt,
        created_at: now,
      }).save();
    },

    async find(tokenHash: string, purpose: TokenPurpose, now: Date): Promise<string | null> {
      const row = await authTokens
        .findOne({ token_hash: tokenHash, purpose, expires_at: live(now) })
        .lean<{ user_id: Types.ObjectId }>();
      return row === null ? null : row.user_id.toHexString();
    },

    async consume(tokenHash: string, purpose: TokenPurpose, now: Date): Promise<string | null> {
      const row = await authTokens
        .findOneAndDelete({ token_hash: tokenHash, purpose, expires_at: live(now) })
        .lean<{ user_id: Types.ObjectId }>();
      return row === null ? null : row.user_id.toHexString();
    },

    async deleteForUser(userId: string, purpose?: TokenPurpose): Promise<void> {
      await authTokens.deleteMany({
        user_id: toOwnerObjectId(userId),
        ...(purpose === undefined ? {} : { purpose }),
      });
    },
  };

  return { users: userRepository, sessions: sessionRepository, tokens: tokenRepository };
}

export type AuthRepository = ReturnType<typeof createAuthRepository>;
