import { randomUUID } from "node:crypto";
import request from "supertest";
import { expect } from "vitest";
import {
  whatsappLinkCode,
  whatsappReply,
  whatsappStatus,
  type WhatsappLinkCode,
  type WhatsappReply,
  type WhatsappStatus,
} from "@barz/shared";
import type { Logger } from "../../src/core/logger.js";
import type { DownloadNetwork } from "../../src/core/net/download.js";
import { buildTestApp } from "../support/app.js";
import {
  accountOf,
  Browser,
  toApiResponse,
  verifiedArtist,
  type ApiResponse,
  type AuthTestApp,
} from "./auth.harness.js";
import type { Artist } from "./songs.harness.js";

export const INTEGRATION_TOKEN = "test-only-integration-token-0123456789abcdef";
export const BOT_NUMBER = "+923009998877";
const MESSAGES_PATH = "/api/v1/integrations/whatsapp/messages";

export async function buildWhatsappTestApp(
  options: {
    enabled?: boolean;
    logger?: Logger;
    env?: Record<string, string>;
    network?: DownloadNetwork;
  } = {},
): Promise<AuthTestApp> {
  const ctx = await buildTestApp({
    sessions: "auth",
    ...(options.logger === undefined ? {} : { logger: options.logger }),
    ...(options.network === undefined ? {} : { network: options.network }),
    env: {
      ...options.env,
      TRUST_PROXY_HOPS: "1",
      LOG_LEVEL: "silent",
      WHATSAPP_ENABLED: String(options.enabled ?? true),
      INTEGRATION_TOKEN,
      WHATSAPP_BOT_NUMBER: BOT_NUMBER,
    },
  });
  // TTL indexes count from the database's real clock; starting the fake clock at real time keeps
  // MongoDB from expiring codes and message ids the moment a test writes them.
  ctx.fakes.clock.set(new Date());
  return { ...ctx, agent: (ip = "203.0.113.10") => new Browser(ctx.app, ip) };
}

let artistCount = 0;

// Each artist signs up from its own address, so auth's per-address limits never trip.
export async function whatsappArtist(ctx: AuthTestApp): Promise<Artist> {
  artistCount += 1;
  const browser = await verifiedArtist(
    ctx,
    `wa-${randomUUID()}@example.com`,
    ctx.agent(`198.51.100.${String(artistCount % 250)}`),
  );
  return { browser, id: accountOf(await browser.get("/me")).id };
}

let phoneCount = 0;

// A fresh Pakistani mobile number, as WhatsApp spells it.
export function newPhone(): string {
  phoneCount += 1;
  return `92301${String(phoneCount).padStart(7, "0")}`;
}

export interface InboundOptions {
  token?: string | null;
  cookie?: string;
  messageId?: string;
}

export async function postInbound(
  ctx: AuthTestApp,
  body: object,
  options: InboundOptions = {},
): Promise<ApiResponse> {
  let test = request(ctx.app).post(MESSAGES_PATH);
  const token = options.token === undefined ? INTEGRATION_TOKEN : options.token;
  if (token !== null) test = test.set("X-Integration-Token", token);
  if (options.cookie !== undefined) test = test.set("Cookie", options.cookie);
  return toApiResponse(await test.send(body));
}

export function message(from: string, text: string | null, extra: object = {}): object {
  return { message_id: `wamid.${randomUUID()}`, from, text, ...extra };
}

// One message from `from`, answered 200.
export async function say(
  ctx: AuthTestApp,
  from: string,
  text: string | null,
  extra: object = {},
): Promise<WhatsappReply> {
  const response = await postInbound(ctx, message(from, text, extra));
  expect(response.status).toBe(200);
  return whatsappReply.parse(response.body);
}

export async function newCode(artist: Artist): Promise<WhatsappLinkCode> {
  const response = await artist.browser.post("/me/whatsapp/link-codes");
  expect(response.status).toBe(201);
  return whatsappLinkCode.parse(response.body);
}

export async function statusOf(artist: Artist): Promise<WhatsappStatus> {
  const response = await artist.browser.get("/me/whatsapp");
  expect(response.status).toBe(200);
  return whatsappStatus.parse(response.body);
}

export async function linkPhone(ctx: AuthTestApp, artist: Artist, phone = newPhone()) {
  const { code } = await newCode(artist);
  expect((await say(ctx, phone, `link ${code}`)).reply).toContain("connect ho gaya");
  return phone;
}
