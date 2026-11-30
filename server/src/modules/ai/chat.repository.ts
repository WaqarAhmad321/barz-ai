import mongoose, { Types, type Connection } from "mongoose";
import type { ChatMessage } from "@barz/shared";
import { toObjectIdOrNull, toOwnerObjectId } from "../../core/db/ids.js";
import { aiModels, STORED_STATUSES } from "./ai.model.js";
import type { TokenUsage } from "./pricing.js";

const DUPLICATE_KEY = 11000;
const STALE_STREAM_MS = 45_000;
const REPLAYED_STATUSES = ["complete", "stopped"] as const;

type StoredStatus = (typeof STORED_STATUSES)[number];
type Selection = ChatMessage["selection"];

export interface MessageRecord {
  id: string;
  role: "user" | "assistant";
  text: string;
  status: StoredStatus;
  excluded: boolean;
  reply_to: string | null;
  selection: Selection;
  suggestion_ids: string[];
  model: string | null;
  error_code: string | null;
  created_at: Date;
}

export interface SummaryRecord {
  id: string;
  summary_text: string;
  decisions: string[];
  rejected: string[];
  open_threads: string[];
  covers_until_id: string;
}

interface MessageRow {
  _id: Types.ObjectId;
  role: "user" | "assistant";
  text: string;
  status: StoredStatus;
  excluded: boolean;
  reply_to: Types.ObjectId | null;
  selection: Selection;
  suggestion_ids: Types.ObjectId[];
  model: string | null;
  error_code: string | null;
  created_at: Date;
}

interface SummaryRow {
  _id: Types.ObjectId;
  summary_text: string;
  decisions?: string[];
  rejected?: string[];
  open_threads?: string[];
  covers_until_id: Types.ObjectId;
}

const MESSAGE_FIELDS = {
  role: 1,
  text: 1,
  status: 1,
  excluded: 1,
  reply_to: 1,
  selection: 1,
  suggestion_ids: 1,
  model: 1,
  error_code: 1,
  created_at: 1,
} as const;

function toRecord(row: MessageRow): MessageRecord {
  return {
    id: row._id.toHexString(),
    role: row.role,
    text: row.text,
    status: row.status,
    excluded: row.excluded,
    reply_to: row.reply_to?.toHexString() ?? null,
    selection: row.selection,
    suggestion_ids: row.suggestion_ids.map((id) => id.toHexString()),
    model: row.model,
    error_code: row.error_code,
    created_at: row.created_at,
  };
}

export class GenerationInProgressError extends Error {}

export interface FinishedReply {
  text: string;
  status: "complete" | "stopped" | "failed" | "refused";
  model: string | null;
  error_code: string | null;
  suggestion_ids: string[];
  usage: TokenUsage | null;
  cost_micro_usd: number;
  prompt_version: string;
  now: Date;
}

export function createChatRepository(db: Connection) {
  const { messages } = aiModels(db);

  function scope(ownerId: string, songId: string) {
    return { owner_id: toOwnerObjectId(ownerId), song_id: toOwnerObjectId(songId) };
  }

  async function claim(ownerId: string, songId: string, replyTo: string, model: string, now: Date) {
    const doc = new messages({
      ...scope(ownerId, songId),
      role: "assistant",
      text: "",
      status: "streaming",
      reply_to: new Types.ObjectId(replyTo),
      model,
      heartbeat_at: now,
      created_at: now,
      updated_at: now,
    });
    await doc.save();
    return doc._id.toHexString();
  }

  return {
    newId(): string {
      return new Types.ObjectId().toHexString();
    },

    // Takes the song's one streaming slot; a reply whose heartbeat stopped (a crashed server)
    // is marked interrupted and the slot is taken over.
    async claimReply(ownerId: string, songId: string, replyTo: string, model: string, now: Date) {
      try {
        return await claim(ownerId, songId, replyTo, model, now);
      } catch (error) {
        if (!(error instanceof mongoose.mongo.MongoServerError && error.code === DUPLICATE_KEY)) {
          throw error;
        }
      }
      const stale = await messages.updateMany(
        {
          song_id: toOwnerObjectId(songId),
          status: "streaming",
          heartbeat_at: mongoose.trusted({ $lt: new Date(now.getTime() - STALE_STREAM_MS) }),
        },
        { $set: { status: "interrupted", updated_at: now } },
      );
      if (stale.modifiedCount === 0) {
        throw new GenerationInProgressError();
      }
      try {
        return await claim(ownerId, songId, replyTo, model, now);
      } catch (error) {
        if (error instanceof mongoose.mongo.MongoServerError && error.code === DUPLICATE_KEY) {
          throw new GenerationInProgressError();
        }
        throw error;
      }
    },

    async insertUser(
      ownerId: string,
      songId: string,
      id: string,
      text: string,
      selection: Selection,
      now: Date,
    ): Promise<MessageRecord> {
      const doc = new messages({
        _id: new Types.ObjectId(id),
        ...scope(ownerId, songId),
        role: "user",
        text,
        status: "complete",
        selection,
        created_at: now,
        updated_at: now,
      });
      await doc.save();
      return toRecord(doc.toObject<MessageRow>());
    },

    async heartbeat(messageId: string, now: Date): Promise<void> {
      await messages.updateOne(
        { _id: new Types.ObjectId(messageId), status: "streaming" },
        { $set: { heartbeat_at: now } },
      );
    },

    async finish(ownerId: string, songId: string, messageId: string, reply: FinishedReply) {
      const { now, suggestion_ids, ...fields } = reply;
      const row = await messages
        .findOneAndUpdate(
          { _id: new Types.ObjectId(messageId), ...scope(ownerId, songId) },
          {
            $set: {
              ...fields,
              suggestion_ids: suggestion_ids.map((id) => new Types.ObjectId(id)),
              heartbeat_at: null,
              updated_at: now,
            },
          },
          { returnDocument: "after", projection: MESSAGE_FIELDS },
        )
        .lean<MessageRow>();
      return row === null ? null : toRecord(row);
    },

    // A refused user turn is never replayed to the model.
    async exclude(messageId: string): Promise<void> {
      await messages.updateOne(
        { _id: new Types.ObjectId(messageId) },
        { $set: { excluded: true } },
      );
    },

    async find(ownerId: string, songId: string, messageId: string) {
      const id = toObjectIdOrNull(messageId);
      if (id === null) {
        return null;
      }
      const row = await messages
        .findOne(
          { _id: id, ...scope(ownerId, songId), role: mongoose.trusted({ $ne: "summary" }) },
          MESSAGE_FIELDS,
        )
        .lean<MessageRow>();
      return row === null ? null : toRecord(row);
    },

    async latestAssistant(ownerId: string, songId: string) {
      const row = await messages
        .findOne(
          {
            ...scope(ownerId, songId),
            role: "assistant",
            status: mongoose.trusted({ $ne: "superseded" }),
          },
          MESSAGE_FIELDS,
        )
        .sort({ _id: -1 })
        .lean<MessageRow>();
      return row === null ? null : toRecord(row);
    },

    async supersede(messageId: string, now: Date): Promise<void> {
      await messages.updateOne(
        { _id: new Types.ObjectId(messageId) },
        { $set: { status: "superseded", updated_at: now } },
      );
    },

    async isStreaming(ownerId: string, songId: string): Promise<boolean> {
      return (await messages.exists({ ...scope(ownerId, songId), status: "streaming" })) !== null;
    },

    async page(ownerId: string, songId: string, limit: number, before: string | null) {
      const filter: Record<string, unknown> = {
        ...scope(ownerId, songId),
        role: mongoose.trusted({ $in: ["user", "assistant"] }),
        status: mongoose.trusted({ $ne: "superseded" }),
      };
      if (before !== null) {
        filter._id = mongoose.trusted({ $lt: new Types.ObjectId(before) });
      }
      const rows = await messages
        .find(filter, MESSAGE_FIELDS)
        .sort({ _id: -1 })
        .limit(limit)
        .lean<MessageRow[]>();
      return rows.map(toRecord);
    },

    // Replayable turns after the summary, oldest first: text only, nothing refused or superseded.
    async replayable(ownerId: string, songId: string, after: string | null) {
      const filter: Record<string, unknown> = {
        ...scope(ownerId, songId),
        role: mongoose.trusted({ $in: ["user", "assistant"] }),
        status: mongoose.trusted({ $in: [...REPLAYED_STATUSES] }),
        excluded: false,
      };
      if (after !== null) {
        filter._id = mongoose.trusted({ $gt: new Types.ObjectId(after) });
      }
      const rows = await messages
        .find(filter, MESSAGE_FIELDS)
        .sort({ _id: 1 })
        .lean<MessageRow[]>();
      return rows.map(toRecord);
    },

    async latestSummary(ownerId: string, songId: string): Promise<SummaryRecord | null> {
      const row = await messages
        .findOne(
          { ...scope(ownerId, songId), role: "summary" },
          { summary_text: 1, decisions: 1, rejected: 1, open_threads: 1, covers_until_id: 1 },
        )
        .sort({ _id: -1 })
        .lean<SummaryRow>();
      if (row === null) {
        return null;
      }
      return {
        id: row._id.toHexString(),
        summary_text: row.summary_text,
        decisions: row.decisions ?? [],
        rejected: row.rejected ?? [],
        open_threads: row.open_threads ?? [],
        covers_until_id: row.covers_until_id.toHexString(),
      };
    },

    async saveSummary(
      ownerId: string,
      songId: string,
      summary: Omit<SummaryRecord, "id">,
      extra: {
        model: string;
        usage: TokenUsage;
        cost_micro_usd: number;
        prompt_version: string;
        now: Date;
      },
    ): Promise<void> {
      const { now, ...fields } = extra;
      await new messages({
        ...scope(ownerId, songId),
        role: "summary",
        status: "complete",
        text: "",
        summary_text: summary.summary_text,
        decisions: summary.decisions,
        rejected: summary.rejected,
        open_threads: summary.open_threads,
        covers_until_id: new Types.ObjectId(summary.covers_until_id),
        ...fields,
        created_at: now,
        updated_at: now,
      }).save();
      // Older summaries are folded into this one.
      await messages.deleteMany({
        ...scope(ownerId, songId),
        role: "summary",
        covers_until_id: mongoose.trusted({ $lt: new Types.ObjectId(summary.covers_until_id) }),
      });
    },

    async clear(ownerId: string, songId: string): Promise<void> {
      await messages.deleteMany(scope(ownerId, songId));
    },

    async deleteAllForUser(ownerId: string): Promise<void> {
      await messages.deleteMany({ owner_id: toOwnerObjectId(ownerId) });
    },
  };
}

export type ChatRepository = ReturnType<typeof createChatRepository>;
