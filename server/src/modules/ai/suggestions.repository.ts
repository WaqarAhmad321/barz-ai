import mongoose, { Types, type ClientSession, type Connection } from "mongoose";
import type {
  WriterLoopReport,
  Direction,
  REJECT_REASONS,
  REPORT_ITEM_KINDS,
  SuggestionKind,
  SuggestionStatus,
  ToolOptions,
  ToolTarget,
} from "@barz/shared";
import { toObjectIdOrNull, toOwnerObjectId } from "../../core/db/ids.js";
import { aiModels } from "./ai.model.js";
import type { TokenUsage } from "./pricing.js";

export interface SuggestionOriginal {
  bars: { bar_id: string; text: string }[] | null;
  title: string | null;
  brief: { theme: string | null; story: string | null; notes: string | null } | null;
}

export type RejectReason = (typeof REJECT_REASONS)[number];

export interface ReportItem {
  kind: (typeof REPORT_ITEM_KINDS)[number];
  bar_ids: string[];
  text: string;
  child_suggestion_id: string | null;
}

export interface Report {
  summary: string;
  items: ReportItem[];
}

export interface SuggestionRecord {
  id: string;
  song_id: string;
  kind: SuggestionKind;
  source: "tool" | "chat" | "feedback";
  chat_message_id: string | null;
  parent_id: string | null;
  target: ToolTarget;
  original: SuggestionOriginal;
  base_revision: number;
  options: ToolOptions | null;
  directions: Direction[];
  report: Report | null;
  status: SuggestionStatus;
  chosen_direction: number | null;
  final_lines: string[] | null;
  reject_reason: RejectReason | null;
  applied_revision: number | null;
  decided_at: Date | null;
  model: string;
  engine_version: string;
  writer_loop: WriterLoopReport | null;
  created_at: Date;
  updated_at: Date;
}

export interface NewSuggestion {
  id?: string;
  kind: SuggestionKind;
  source: "tool" | "chat" | "feedback";
  chat_message_id: string | null;
  parent_id: string | null;
  target: ToolTarget;
  original: SuggestionOriginal;
  base_revision: number;
  options: ToolOptions | null;
  directions: Direction[];
  report: Report | null;
  status: SuggestionStatus;
  model: string;
  engine_version: string;
  writer_loop?: WriterLoopReport | null;
  repair_rounds: number;
  usage: TokenUsage | null;
  cost_micro_usd: number;
  now: Date;
}

interface SuggestionRow extends Omit<
  SuggestionRecord,
  "id" | "song_id" | "chat_message_id" | "parent_id" | "final_lines" | "writer_loop"
> {
  _id: Types.ObjectId;
  song_id: Types.ObjectId;
  chat_message_id: Types.ObjectId | null;
  parent_id: Types.ObjectId | null;
  final_lines?: string[] | null;
  writer_loop?: WriterLoopReport | null;
}

function toRecord(row: SuggestionRow): SuggestionRecord {
  return {
    ...row,
    id: row._id.toHexString(),
    song_id: row.song_id.toHexString(),
    chat_message_id: row.chat_message_id?.toHexString() ?? null,
    parent_id: row.parent_id?.toHexString() ?? null,
    final_lines: row.final_lines ?? null,
    writer_loop: row.writer_loop ?? null,
  };
}

const FIELDS = { usage: 0, cost_micro_usd: 0, repair_rounds: 0, owner_id: 0 } as const;

export function createSuggestionsRepository(db: Connection) {
  const { suggestions } = aiModels(db);

  function scope(ownerId: string, songId: string) {
    return { owner_id: toOwnerObjectId(ownerId), song_id: toOwnerObjectId(songId) };
  }

  return {
    newId(): string {
      return new Types.ObjectId().toHexString();
    },

    async insert(
      ownerId: string,
      songId: string,
      suggestion: NewSuggestion,
      session?: ClientSession,
    ) {
      const { now, id, chat_message_id, parent_id, ...fields } = suggestion;
      const doc = new suggestions({
        ...fields,
        ...(id === undefined ? {} : { _id: new Types.ObjectId(id) }),
        ...scope(ownerId, songId),
        chat_message_id: chat_message_id === null ? null : new Types.ObjectId(chat_message_id),
        parent_id: parent_id === null ? null : new Types.ObjectId(parent_id),
        created_at: now,
        updated_at: now,
      });
      await doc.save(session === undefined ? {} : { session });
      return toRecord(doc.toObject<SuggestionRow>());
    },

    async find(ownerId: string, songId: string, suggestionId: string, session?: ClientSession) {
      const id = toObjectIdOrNull(suggestionId);
      if (id === null) {
        return null;
      }
      const row = await suggestions
        .findOne(
          { _id: id, ...scope(ownerId, songId) },
          FIELDS,
          session === undefined ? {} : { session },
        )
        .lean<SuggestionRow>();
      return row === null ? null : toRecord(row);
    },

    async list(
      ownerId: string,
      songId: string,
      filter: { status?: SuggestionStatus | undefined; kind?: SuggestionKind | undefined },
      limit: number,
      before: string | null,
    ) {
      const query: Record<string, unknown> = { ...scope(ownerId, songId) };
      if (filter.status !== undefined) query.status = filter.status;
      if (filter.kind !== undefined) query.kind = filter.kind;
      if (before !== null) query._id = mongoose.trusted({ $lt: new Types.ObjectId(before) });
      const rows = await suggestions
        .find(query, FIELDS)
        .sort({ _id: -1 })
        .limit(limit)
        .lean<SuggestionRow[]>();
      return rows.map(toRecord);
    },

    async decide(
      ownerId: string,
      songId: string,
      suggestionId: string,
      decision: {
        status: SuggestionStatus;
        chosen_direction: number | null;
        final_lines: string[] | null;
        reject_reason: RejectReason | null;
        applied_revision: number | null;
        now: Date;
      },
      session?: ClientSession,
    ) {
      const { now, ...fields } = decision;
      const row = await suggestions
        .findOneAndUpdate(
          { _id: new Types.ObjectId(suggestionId), ...scope(ownerId, songId), status: "pending" },
          {
            $set: {
              ...fields,
              final_lines: fields.final_lines ?? undefined,
              decided_at: now,
              updated_at: now,
            },
          },
          {
            returnDocument: "after",
            projection: FIELDS,
            ...(session === undefined ? {} : { session }),
          },
        )
        .lean<SuggestionRow>();
      return row === null ? null : toRecord(row);
    },

    async setReportChildren(ownerId: string, songId: string, suggestionId: string, report: Report) {
      await suggestions.updateOne(
        { _id: new Types.ObjectId(suggestionId), ...scope(ownerId, songId) },
        { $set: { report } },
      );
    },

    async decidedPage(
      ownerId: string,
      songId: string,
      before: { at: Date; id: string } | null,
      limit: number,
    ) {
      const older: Record<string, unknown> =
        before === null
          ? { decided_at: mongoose.trusted({ $type: "date" }) }
          : {
              $or: [
                { decided_at: mongoose.trusted({ $lt: before.at }) },
                {
                  decided_at: before.at,
                  _id: mongoose.trusted({ $lt: new Types.ObjectId(before.id) }),
                },
              ],
            };
      const filter: Record<string, unknown> = {
        ...scope(ownerId, songId),
        status: mongoose.trusted({ $in: ["accepted", "edited", "rejected"] }),
        ...older,
      };
      const rows = await suggestions
        .find(filter, FIELDS)
        .sort({ decided_at: -1, _id: -1 })
        .limit(limit)
        .lean<SuggestionRow[]>();
      return rows.map(toRecord);
    },

    async countKept(ownerId: string) {
      return suggestions.countDocuments({
        owner_id: toOwnerObjectId(ownerId),
        status: mongoose.trusted({ $in: ["accepted", "edited"] }),
      });
    },

    async recentKept(ownerId: string, limit: number) {
      const rows = await suggestions
        .find(
          {
            owner_id: toOwnerObjectId(ownerId),
            status: mongoose.trusted({ $in: ["accepted", "edited"] }),
          },
          FIELDS,
        )
        .sort({ decided_at: -1, _id: -1 })
        .limit(limit)
        .lean<SuggestionRow[]>();
      return rows.map(toRecord);
    },

    async deleteForSong(ownerId: string, songId: string): Promise<void> {
      await suggestions.deleteMany(scope(ownerId, songId));
    },

    async deleteAllForUser(ownerId: string): Promise<void> {
      await suggestions.deleteMany({ owner_id: toOwnerObjectId(ownerId) });
    },
  };
}

export type SuggestionsRepository = ReturnType<typeof createSuggestionsRepository>;
