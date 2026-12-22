import {
  WHATSAPP_CODE_TTL_MS,
  whatsappLinkCode,
  whatsappStatus,
  type WhatsappInboundMessage,
  type WhatsappLinkCode,
  type WhatsappReply,
  type WhatsappStatus,
} from "@barz/shared";
import { z } from "zod";
import type { CoreServices } from "../../app.js";
import type {
  EventRecipient,
  IntegrationEvent,
  IntegrationEventData,
} from "../../core/integrations/events.js";
import {
  AppError,
  ConflictError,
  RateLimitedError,
  ServiceUnavailableError,
} from "../../core/http/errors.js";
import { aiModule } from "../ai/index.js";
import { beatsModule, IMPORT_FAILURE_REASONS } from "../beats/index.js";
import { ideasModule } from "../ideas/index.js";
import { songsModule } from "../songs/index.js";
import { hashLinkCode, isWellFormedCode, newLinkCode, parseLinkCommand } from "./link-code.js";
import { maskPhone, normalisePhone } from "./phone.js";
import { createPocketHandlers, type PocketContext } from "./pocket.js";
import { appLinks, fitMessage, leadForward, REPLIES } from "./replies.js";
import type { WhatsappRepository } from "./whatsapp.repository.js";

const HOUR_MS = 60 * 60 * 1000;
const GREETING_INTERVAL_MS = 24 * HOUR_MS;
const CODE_ATTEMPTS = 5;
export const INBOUND_POLICY = { name: "whatsapp_inbound", limit: 20, window_ms: 60 * 1000 };
export const WRONG_CODE_POLICY = { name: "whatsapp_wrong_code", limit: 10, window_ms: HOUR_MS };

const EMPTY_ANSWER: WhatsappReply = { reply: null, forward_to_owner: null, sender: null };

const beatImportedData = z.object({
  beat_id: z.string(),
  title: z.string(),
  bpm: z.number().nullable(),
});
const beatImportFailedData = z.object({
  reason: z.enum(IMPORT_FAILURE_REASONS),
  title: z.string().nullable(),
});

class InvalidSenderError extends AppError {
  constructor() {
    super("invalid_sender", "The sender is not a phone number. Resolve hidden ids before calling.");
  }
}

class LinkRefused extends Error {
  readonly reply: string;
  constructor(reply: string) {
    super("link refused");
    this.reply = reply;
  }
}

type Outcome =
  | "duplicate"
  | "linked"
  | "link_failed"
  | "link_refused"
  | "link_blocked"
  | "lead"
  | "voice_note"
  | "attachment"
  | "song_choice"
  | "intent";

export function createWhatsappService(core: CoreServices, repo: WhatsappRepository) {
  const { config, clock, logger } = core;
  const links = appLinks(config.http.appOrigin);
  const { imports } = beatsModule(core);
  const pocket = createPocketHandlers({
    beats: {
      youtubeEnabled: config.beats.importYoutube,
      enqueueImport: (userId, request) => imports.enqueueImport(userId, request),
    },
    ideas: ideasModule(core),
    songs: songsModule(core),
    ai: aiModule(core),
    repo,
    clock,
    links,
  });

  const unavailable = () =>
    new ServiceUnavailableError(
      "whatsapp_unavailable",
      "WhatsApp isn't turned on for this studio yet.",
    );

  function codeKey(): string {
    const { token } = config.integrations;
    if (!config.whatsapp.enabled || token === null) {
      throw unavailable();
    }
    return token;
  }

  async function redeemCode(
    phone: string,
    code: string,
  ): Promise<{ reply: string; outcome: Outcome }> {
    try {
      await core.limits.check(WRONG_CODE_POLICY, phone);
    } catch (error) {
      if (error instanceof RateLimitedError) {
        return { reply: REPLIES.tooManyCodeTries, outcome: "link_blocked" };
      }
      throw error;
    }
    const now = clock.now();
    const codeHash = isWellFormedCode(code) ? hashLinkCode(code, codeKey()) : null;
    try {
      const linked = await core.withTransaction(async () => {
        const userId = codeHash === null ? null : await repo.takeCode(codeHash, now);
        if (userId === null) return false;
        const conflict = await repo.insertLink(userId, phone, now);
        if (conflict !== null) {
          // Thrown to roll back, so the code is not spent on a refused link.
          throw new LinkRefused(
            conflict === "phone_taken" ? REPLIES.numberAlreadyConnected : REPLIES.accountHasNumber,
          );
        }
        await repo.deleteLead(phone);
        return true;
      });
      if (linked) {
        return { reply: REPLIES.linked, outcome: "linked" };
      }
    } catch (error) {
      if (error instanceof LinkRefused) {
        return { reply: error.reply, outcome: "link_refused" };
      }
      throw error;
    }
    try {
      await core.limits.hit(WRONG_CODE_POLICY, phone);
    } catch (error) {
      if (!(error instanceof RateLimitedError)) throw error;
    }
    return { reply: REPLIES.codeFailed, outcome: "link_failed" };
  }

  async function answerStranger(
    phone: string,
    message: WhatsappInboundMessage,
  ): Promise<{ answer: WhatsappReply; outcome: Outcome }> {
    const text = message.text ?? "";
    const code = message.media === null ? parseLinkCommand(text) : null;
    if (code !== null) {
      const { reply, outcome } = await redeemCode(phone, code);
      const sender = outcome === "linked" ? "artist" : "stranger";
      return { answer: { reply, forward_to_owner: null, sender }, outcome };
    }
    const now = clock.now();
    await repo.touchLead(phone, now);
    const greet = await repo.claimGreeting(
      phone,
      now,
      new Date(now.getTime() - GREETING_INTERVAL_MS),
    );
    return {
      answer: {
        reply: greet ? REPLIES.stranger(links) : null,
        forward_to_owner: { text: leadForward(phone, text, message.media !== null) },
        sender: "stranger",
      },
      outcome: "lead",
    };
  }

  async function answerArtist(
    ctx: PocketContext,
    message: WhatsappInboundMessage,
  ): Promise<{ reply: string; outcome: Outcome; intent?: string }> {
    const text = message.text ?? "";
    if (message.media !== null) {
      // Any message ends a pending "which song?", an attachment too. Voice notes are never
      // imported or transcribed (rule 10); other audio files become beats (FR-WA-17).
      await repo.takeSongChoice(ctx.phone, clock.now());
      if (message.media.voice) return { reply: REPLIES.voiceNote, outcome: "voice_note" };
      return {
        reply: await pocket.importAttachment(ctx, message.media, message.text),
        outcome: "attachment",
      };
    }
    if (parseLinkCommand(text) !== null) {
      return { reply: REPLIES.numberAlreadyConnected, outcome: "link_refused" };
    }
    const chosen = await pocket.answerChoice(ctx, text);
    if (chosen !== null) {
      return { reply: chosen, outcome: "song_choice", intent: "add_to_song" };
    }
    const intent = await pocket.resolveIntent(ctx, text);
    return { reply: await pocket.run(ctx, intent), outcome: "intent", intent: intent.intent };
  }

  function eventText(event: IntegrationEvent, data: IntegrationEventData): string {
    if (event === "beat_imported") {
      const beat = beatImportedData.parse(data);
      return REPLIES.beatImported({ id: beat.beat_id, title: beat.title, bpm: beat.bpm }, links);
    }
    const failed = beatImportFailedData.parse(data);
    return REPLIES.beatImportFailed(failed.reason, failed.title);
  }

  return {
    // The event pipe's recipient (§6.2): the phone is read now, so an unlinked artist gets nothing.
    async eventRecipient(
      userId: string,
      event: IntegrationEvent,
      data: IntegrationEventData,
    ): Promise<EventRecipient | null> {
      const link = await repo.findLinkByUser(userId);
      if (link === null) return null;
      return { phone: link.phone, text: fitMessage(eventText(event, data)) };
    },

    async createLinkCode(userId: string): Promise<WhatsappLinkCode> {
      const key = codeKey();
      if ((await repo.findLinkByUser(userId)) !== null) {
        throw new ConflictError(
          "already_linked",
          "A WhatsApp number is already connected. Unlink it first to connect another.",
        );
      }
      const now = clock.now();
      const expiresAt = new Date(now.getTime() + WHATSAPP_CODE_TTL_MS);
      for (let attempt = 0; attempt < CODE_ATTEMPTS; attempt += 1) {
        const code = newLinkCode();
        if (await repo.replaceCode(userId, hashLinkCode(code, key), expiresAt, now)) {
          return whatsappLinkCode.parse({
            code,
            expires_at: expiresAt.toISOString(),
            bot_number: config.whatsapp.botNumber,
          });
        }
      }
      throw new Error("Could not find a free link code.");
    },

    async getStatus(userId: string): Promise<WhatsappStatus> {
      const link = await repo.findLinkByUser(userId);
      return whatsappStatus.parse({
        enabled: config.whatsapp.enabled,
        linked: link !== null,
        phone_masked: link === null ? null : maskPhone(link.phone),
        linked_at: link === null ? null : link.linked_at.toISOString(),
        bot_number: config.whatsapp.botNumber,
      });
    },

    // Also the account-deletion cascade: the link, the code and the phone's pending choice.
    async unlink(userId: string): Promise<void> {
      await core.withTransaction(async () => {
        const phone = await repo.deleteLinkByUser(userId);
        await repo.deleteCodesForUser(userId);
        if (phone !== null) {
          await repo.deleteConversation(phone);
        }
      });
    },

    async handleInbound(message: WhatsappInboundMessage): Promise<WhatsappReply> {
      const phone = normalisePhone(message.from);
      if (phone === null) {
        throw new InvalidSenderError();
      }
      await core.limits.hit(INBOUND_POLICY, phone);
      const log = { message_id: message.message_id, phone: maskPhone(phone) };
      if (!(await repo.claimMessage(message.message_id, clock.now()))) {
        logger.info({ ...log, outcome: "duplicate" }, "whatsapp message handled");
        return EMPTY_ANSWER;
      }
      const link = await repo.findLinkByPhone(phone);
      if (link === null) {
        const { answer, outcome } = await answerStranger(phone, message);
        logger.info({ ...log, outcome }, "whatsapp message handled");
        return answer;
      }
      const { reply, outcome, intent } = await answerArtist(
        { userId: link.user_id, phone },
        message,
      );
      logger.info({ ...log, outcome, intent }, "whatsapp message handled");
      return { reply: fitMessage(reply), forward_to_owner: null, sender: "artist" };
    },
  };
}

export type WhatsappService = ReturnType<typeof createWhatsappService>;
