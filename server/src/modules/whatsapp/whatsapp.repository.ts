import mongoose, { Types, type Connection } from "mongoose";
import { toOwnerObjectId } from "../../core/db/ids.js";
import { isDuplicateKeyError } from "../../core/jobs/jobs.repository.js";
import { whatsappModels } from "./whatsapp.model.js";

export interface LinkRecord {
  user_id: string;
  phone: string;
  linked_at: Date;
}

interface LinkRow {
  user_id: Types.ObjectId;
  phone: string;
  linked_at: Date;
}

const toLink = (row: LinkRow): LinkRecord => ({
  user_id: row.user_id.toHexString(),
  phone: row.phone,
  linked_at: row.linked_at,
});

export type LinkConflict = "phone_taken" | "user_has_phone";

export interface SongChoice {
  intent: "add_to_song";
  bars: string[];
  song_ids: string[];
}

interface ChoiceRow {
  payload: { intent: string; bars: string[]; song_ids: Types.ObjectId[] };
}

function duplicateField(error: unknown): string | null {
  if (!isDuplicateKeyError(error) || !(error instanceof Error) || !("keyPattern" in error)) {
    return null;
  }
  const pattern = error.keyPattern;
  return typeof pattern === "object" && pattern !== null ? (Object.keys(pattern)[0] ?? null) : null;
}

export function createWhatsappRepository(db: Connection) {
  const { links, codes, leads, conversations, processed } = whatsappModels(db);

  return {
    async findLinkByPhone(phone: string): Promise<LinkRecord | null> {
      const row = await links.findOne({ phone }).lean<LinkRow>();
      return row === null ? null : toLink(row);
    },

    async findLinkByUser(userId: string): Promise<LinkRecord | null> {
      const row = await links.findOne({ user_id: toOwnerObjectId(userId) }).lean<LinkRow>();
      return row === null ? null : toLink(row);
    },

    // Null on success, or which unique rule refused the link.
    async insertLink(userId: string, phone: string, now: Date): Promise<LinkConflict | null> {
      try {
        await new links({
          user_id: toOwnerObjectId(userId),
          phone,
          linked_at: now,
          created_at: now,
          updated_at: now,
        }).save();
        return null;
      } catch (error) {
        const field = duplicateField(error);
        if (field === "phone") return "phone_taken";
        if (field === "user_id") return "user_has_phone";
        throw error;
      }
    },

    // The phone of the removed link, so its pending choice can go too.
    async deleteLinkByUser(userId: string): Promise<string | null> {
      const row = await links
        .findOneAndDelete({ user_id: toOwnerObjectId(userId) })
        .lean<LinkRow>();
      return row === null ? null : row.phone;
    },

    // One active code per user: a new code replaces the old one. False when the hash is taken.
    async replaceCode(
      userId: string,
      codeHash: string,
      expiresAt: Date,
      now: Date,
    ): Promise<boolean> {
      try {
        await codes.findOneAndUpdate(
          { user_id: toOwnerObjectId(userId) },
          {
            $set: { code_hash: codeHash, expires_at: expiresAt, updated_at: now },
            $setOnInsert: { created_at: now },
          },
          { upsert: true },
        );
        return true;
      } catch (error) {
        if (duplicateField(error) === "code_hash") return false;
        throw error;
      }
    },

    // Deletes an unexpired code and returns its owner, so a code works once.
    async takeCode(codeHash: string, now: Date): Promise<string | null> {
      const row = await codes
        .findOneAndDelete({ code_hash: codeHash, expires_at: mongoose.trusted({ $gt: now }) })
        .lean<{ user_id: Types.ObjectId }>();
      return row === null ? null : row.user_id.toHexString();
    },

    async deleteCodesForUser(userId: string): Promise<void> {
      await codes.deleteMany({ user_id: toOwnerObjectId(userId) });
    },

    // Creates the lead on its first message and counts every message.
    async touchLead(phone: string, now: Date): Promise<void> {
      await leads.updateOne(
        { phone },
        {
          $set: { last_message_at: now, updated_at: now },
          $inc: { message_count: 1 },
          $setOnInsert: { first_message_at: now, last_greeted_at: null, created_at: now },
        },
        { upsert: true },
      );
    },

    // True for exactly one caller when the lead was never greeted or was greeted before `since`.
    async claimGreeting(phone: string, now: Date, since: Date): Promise<boolean> {
      const result = await leads.updateOne(
        {
          phone,
          $or: [{ last_greeted_at: null }, { last_greeted_at: mongoose.trusted({ $lte: since }) }],
        },
        { $set: { last_greeted_at: now } },
      );
      return result.modifiedCount > 0;
    },

    async deleteLead(phone: string): Promise<void> {
      await leads.deleteOne({ phone });
    },

    // One pending "which song?" per phone; a new one replaces the old.
    async saveSongChoice(
      phone: string,
      choice: SongChoice,
      expiresAt: Date,
      now: Date,
    ): Promise<void> {
      await conversations.updateOne(
        { phone },
        {
          $set: {
            kind: "pick_song",
            payload: {
              intent: choice.intent,
              bars: choice.bars,
              song_ids: choice.song_ids.map((id) => new Types.ObjectId(id)),
            },
            expires_at: expiresAt,
            updated_at: now,
          },
          $setOnInsert: { created_at: now },
        },
        { upsert: true },
      );
    },

    // Read and delete in one step, so a choice is answered once; an expired one counts as none.
    async takeSongChoice(phone: string, now: Date): Promise<SongChoice | null> {
      const row = await conversations
        .findOneAndDelete({ phone, kind: "pick_song", expires_at: mongoose.trusted({ $gt: now }) })
        .lean<ChoiceRow>();
      if (row?.payload.intent !== "add_to_song") return null;
      return {
        intent: "add_to_song",
        bars: row.payload.bars,
        song_ids: row.payload.song_ids.map((id) => id.toHexString()),
      };
    },

    async deleteConversation(phone: string): Promise<void> {
      await conversations.deleteOne({ phone });
    },

    // True for the first delivery of a message id, false for a redelivery.
    async claimMessage(messageId: string, now: Date): Promise<boolean> {
      try {
        await new processed({ message_id: messageId, created_at: now }).save();
        return true;
      } catch (error) {
        if (isDuplicateKeyError(error)) return false;
        throw error;
      }
    },
  };
}

export type WhatsappRepository = ReturnType<typeof createWhatsappRepository>;
