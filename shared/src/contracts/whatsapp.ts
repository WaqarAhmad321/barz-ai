import type { RouteConfig } from "@asteasolutions/zod-to-openapi";
import { z } from "zod";
import { timestamp } from "./common.js";
import { created, endpoint, noContent, ok } from "./http.js";

export const WHATSAPP_CODE_LENGTH = 6;
export const WHATSAPP_CODE_TTL_MS = 10 * 60 * 1000;
export const WHATSAPP_TEXT_MAX = 4000;
export const WHATSAPP_REPLY_MAX = 1000;
export const WHATSAPP_FORWARD_MAX = 1000;
export const WHATSAPP_MESSAGE_ID_MAX = 200;
export const WHATSAPP_SENDER_MAX = 100;
export const WHATSAPP_MEDIA_URL_MAX = 2048;
export const POCKET_BARS_MAX = 16;
export const POCKET_SONG_QUERY_MAX = 120;
export const POCKET_PARSE_TEXT_MAX = 2000;
export const POCKET_SONG_TITLES_MAX = 50;
export const POCKET_SONG_MATCHES_MAX = 5;
export const POCKET_CHOICE_TTL_MS = 10 * 60 * 1000;

export const e164Phone = z
  .string()
  .regex(/^\+[1-9]\d{7,14}$/, "Must be an E.164 phone number such as +923001234567.")
  .meta({ description: "An E.164 phone number.", example: "+923001234567" });

export const whatsappLinkCode = z
  .object({
    code: z
      .string()
      .regex(/^\d{6}$/)
      .meta({ description: "Send `link <code>` to the bot number on WhatsApp." }),
    expires_at: timestamp,
    bot_number: e164Phone.nullable(),
  })
  .meta({ id: "WhatsappLinkCode" });
export type WhatsappLinkCode = z.infer<typeof whatsappLinkCode>;

export const whatsappStatus = z
  .object({
    enabled: z.boolean(),
    linked: z.boolean(),
    phone_masked: z
      .string()
      .nullable()
      .meta({ description: "Country code and last four digits only.", example: "+92••••••4567" }),
    linked_at: timestamp.nullable(),
    bot_number: e164Phone.nullable(),
  })
  .meta({ id: "WhatsappStatus" });
export type WhatsappStatus = z.infer<typeof whatsappStatus>;

export const whatsappMedia = z
  .strictObject({
    url: z.string().min(1).max(WHATSAPP_MEDIA_URL_MAX),
    mime: z.string().min(1).max(200),
    filename: z.string().max(500).nullable().default(null),
    voice: z.boolean().default(false).meta({ description: "True for a recorded voice note." }),
  })
  .meta({ id: "WhatsappMedia" });
export type WhatsappMedia = z.infer<typeof whatsappMedia>;

export const whatsappInboundMessage = z
  .strictObject({
    message_id: z.string().trim().min(1).max(WHATSAPP_MESSAGE_ID_MAX),
    from: z.string().min(1).max(WHATSAPP_SENDER_MAX).meta({
      description:
        "The sender's phone number in any common spelling (`923001234567`, `+92 300 1234567`, `923001234567@c.us`).",
    }),
    text: z.string().max(WHATSAPP_TEXT_MAX).nullable().default(null),
    media: whatsappMedia.nullable().default(null),
  })
  .meta({ id: "WhatsappInboundMessage" });
export type WhatsappInboundMessage = z.infer<typeof whatsappInboundMessage>;

export const whatsappReply = z
  .object({
    reply: z.string().max(WHATSAPP_REPLY_MAX).nullable(),
    forward_to_owner: z.object({ text: z.string().max(WHATSAPP_FORWARD_MAX) }).nullable(),
    sender: z.enum(["artist", "stranger"]).nullable().meta({
      description:
        "Whether the number is linked to an artist, after this message ran. Null for a redelivered message.",
    }),
  })
  .meta({ id: "WhatsappReply" });
export type WhatsappReply = z.infer<typeof whatsappReply>;

// One shape for the keyword parser and the AI parser (ai FR-AI-26), so one dispatcher serves both.
// Bars are not capped here: the handler cuts them to POCKET_BARS_MAX and says so in the reply.
export const pocketIntent = z.discriminatedUnion("intent", [
  z.object({ intent: z.literal("save_idea"), text: z.string().min(1) }),
  z.object({
    intent: z.literal("new_song"),
    title: z.string().nullable(),
    bars: z.array(z.string()),
  }),
  z.object({
    intent: z.literal("add_to_song"),
    song_query: z.string().min(1).max(POCKET_SONG_QUERY_MAX),
    bars: z.array(z.string()),
  }),
  z.object({ intent: z.literal("list_songs") }),
  z.object({ intent: z.literal("list_ideas") }),
  z.object({
    intent: z.literal("beat_link"),
    url: z.string().min(1),
    title: z.string().nullable(),
  }),
  z.object({ intent: z.literal("help") }),
  z.object({ intent: z.literal("other") }),
]);
export type PocketIntent = z.infer<typeof pocketIntent>;
export type PocketIntentName = PocketIntent["intent"];

export const whatsappEndpoints: RouteConfig[] = [
  endpoint({
    module: "whatsapp",
    method: "post",
    path: "/me/whatsapp/link-codes",
    operationId: "createWhatsappLinkCode",
    summary: "Get a code to link a WhatsApp number",
    description:
      "A 6-digit code valid for 10 minutes; a new code replaces the old one. 5 codes an hour.",
    access: "verified",
    success: { 201: created("The code and the bot number.", whatsappLinkCode) },
    errors: { 409: ["already_linked"], 503: ["whatsapp_unavailable"] },
    error_notes: {
      409: "`already_linked`: unlink the current number first.",
      503: "`whatsapp_unavailable`: WhatsApp is turned off on this server.",
    },
  }),
  endpoint({
    module: "whatsapp",
    method: "get",
    path: "/me/whatsapp",
    operationId: "getWhatsappStatus",
    summary: "WhatsApp link status",
    description: "The full number never leaves the server; only the masked one does.",
    access: "verified",
    success: { 200: ok("Whether WhatsApp is on and linked.", whatsappStatus) },
  }),
  endpoint({
    module: "whatsapp",
    method: "delete",
    path: "/me/whatsapp",
    operationId: "unlinkWhatsapp",
    summary: "Unlink WhatsApp",
    description: "Deletes the link, any active code and any pending choice. Idempotent.",
    access: "verified",
    success: { 204: noContent("The number is no longer linked.") },
  }),
  endpoint({
    module: "whatsapp",
    method: "post",
    path: "/integrations/whatsapp/messages",
    operationId: "handleWhatsappMessage",
    summary: "Handle one inbound WhatsApp message (n8n only)",
    description:
      "Authenticated by `X-Integration-Token`, never by a session. Idempotent on `message_id` for 24 hours. 20 messages a minute per phone. A body is at most 16 KB.",
    access: "integration",
    body: { kind: "json", schema: whatsappInboundMessage },
    success: { 200: ok("What to send back, and what to forward to the owner.", whatsappReply) },
    errors: { 400: ["invalid_sender"] },
    error_notes: { 400: "`invalid_sender`: `from` is not a phone number (a group or hidden id)." },
  }),
];
