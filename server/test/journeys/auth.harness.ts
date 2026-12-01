import type { Express } from "express";
import request from "supertest";
import {
  currentAccount,
  problemDetails,
  profile,
  sessionPage,
  type CurrentAccount,
  type Profile,
  type SessionPage,
} from "@barz/shared";
import { expect } from "vitest";
import { z } from "zod";
import type { MailTemplate } from "../../src/core/email/templates.js";
import { APP_ORIGIN, buildTestApp, type TestApp } from "../support/app.js";

export const PASSWORD = "bars-over-beats-42";
export const NEW_PASSWORD = "verse-two-hook-77";
export const COOKIE_NAME = "barz_session";
const API = "/api/v1";

export interface AuthTestApp extends TestApp {
  agent(ip?: string): Browser;
}

export async function buildAuthTestApp(env: Record<string, string> = {}): Promise<AuthTestApp> {
  const ctx = await buildTestApp({
    sessions: "auth",
    env: { TRUST_PROXY_HOPS: "1", LOG_LEVEL: "silent", ...env },
  });
  return { ...ctx, agent: (ip = "203.0.113.10") => new Browser(ctx.app, ip) };
}

export interface ApiResponse {
  status: number;
  headers: Record<string, string | undefined>;
  cookies: string[];
  body: unknown;
}

const headerRecord = z.record(z.string(), z.union([z.string(), z.array(z.string())]).optional());

export function toApiResponse(response: request.Response): ApiResponse {
  const headers = headerRecord.parse(response.headers);
  const cookies = headers["set-cookie"];
  const flat: Record<string, string | undefined> = {};
  for (const [name, value] of Object.entries(headers)) {
    flat[name] = Array.isArray(value) ? value.join(", ") : value;
  }
  return {
    status: response.status,
    headers: flat,
    cookies: Array.isArray(cookies) ? cookies : cookies === undefined ? [] : [cookies],
    body: z.unknown().parse(response.body),
  };
}

export const accountOf = (response: ApiResponse): CurrentAccount =>
  currentAccount.parse(response.body);
export const profileOf = (response: ApiResponse): Profile => profile.parse(response.body);
export const sessionsOf = (response: ApiResponse): SessionPage => sessionPage.parse(response.body);
export const errorsOf = (response: ApiResponse): Record<string, string[]> =>
  problemDetails.parse(response.body).errors ?? {};
export function omitKeys(record: unknown, keys: readonly string[]): Record<string, unknown> {
  return Object.fromEntries(
    Object.entries(z.record(z.string(), z.unknown()).parse(record)).filter(
      ([key]) => !keys.includes(key),
    ),
  );
}

export const firstSessionId = (response: ApiResponse): string => {
  const [first] = sessionsOf(response).items;
  expect(first).toBeDefined();
  return first?.id ?? "";
};

export const fieldOf = (response: ApiResponse, field: string): unknown =>
  z.record(z.string(), z.unknown()).parse(response.body)[field];

function sessionCookieOf(response: ApiResponse): string | null {
  for (const line of response.cookies) {
    const [pair] = line.split(";");
    const [name, value] = (pair ?? "").split("=");
    if ((name === COOKIE_NAME || name === `__Host-${COOKIE_NAME}`) && value !== undefined) {
      return value;
    }
  }
  return null;
}

export function setCookieLines(response: ApiResponse): string[] {
  return response.cookies;
}

export function clearsCookie(response: ApiResponse): boolean {
  return setCookieLines(response).some(
    (line) => line.startsWith(`${COOKIE_NAME}=;`) && line.includes("Expires=Thu, 01 Jan 1970"),
  );
}

// A device: its own IP, user agent and cookie, sending the allowed Origin on every call.
export class Browser {
  token: string | null = null;
  userAgent =
    "Mozilla/5.0 (X11; Linux x86_64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/130.0 Safari/537.36";
  private readonly app: Express;
  private readonly ip: string;

  constructor(app: Express, ip: string) {
    this.app = app;
    this.ip = ip;
  }

  private prepare(test: request.Test): request.Test {
    test
      .set("Origin", APP_ORIGIN)
      .set("X-Forwarded-For", this.ip)
      .set("User-Agent", this.userAgent);
    if (this.token !== null) {
      test.set("Cookie", `${COOKIE_NAME}=${this.token}`);
    }
    return test;
  }

  private async keep(test: request.Test): Promise<ApiResponse> {
    const response = toApiResponse(await test);
    const value = sessionCookieOf(response);
    if (value !== null) {
      this.token = value === "" ? null : value;
    }
    return response;
  }

  get(path: string): Promise<ApiResponse> {
    return this.keep(this.prepare(request(this.app).get(`${API}${path}`)));
  }

  getWithHeaders(path: string, headers: Record<string, string>): Promise<ApiResponse> {
    return this.keep(this.prepare(request(this.app).get(`${API}${path}`)).set(headers));
  }

  post(path: string, body?: object, headers: Record<string, string> = {}): Promise<ApiResponse> {
    return this.keep(
      this.prepare(request(this.app).post(`${API}${path}`))
        .set(headers)
        .send(body),
    );
  }

  put(path: string, body?: object): Promise<ApiResponse> {
    return this.keep(this.prepare(request(this.app).put(`${API}${path}`)).send(body));
  }

  patch(path: string, body: object, headers: Record<string, string> = {}): Promise<ApiResponse> {
    return this.keep(
      this.prepare(request(this.app).patch(`${API}${path}`))
        .set("Content-Type", "application/merge-patch+json")
        .set(headers)
        .send(JSON.stringify(body)),
    );
  }

  delete(path: string, headers: Record<string, string> = {}): Promise<ApiResponse> {
    return this.keep(this.prepare(request(this.app).delete(`${API}${path}`)).set(headers));
  }

  upload(
    path: string,
    file: Buffer,
    filename: string,
    contentType: string,
    field = "file",
  ): Promise<ApiResponse> {
    return this.keep(
      this.prepare(request(this.app).put(`${API}${path}`)).attach(field, file, {
        filename,
        contentType,
      }),
    );
  }

  postFile(
    path: string,
    file: Buffer,
    filename: string,
    contentType: string,
    fields: Readonly<Record<string, string>> = {},
    headers: Readonly<Record<string, string>> = {},
  ): Promise<ApiResponse> {
    let test = this.prepare(request(this.app).post(`${API}${path}`));
    for (const [name, value] of Object.entries(headers)) {
      test = test.set(name, value);
    }
    for (const [name, value] of Object.entries(fields)) {
      test = test.field(name, value);
    }
    return this.keep(test.attach("file", file, { filename, contentType }));
  }

  postForm(path: string, fields: Readonly<Record<string, string>>): Promise<ApiResponse> {
    let test = this.prepare(request(this.app).post(`${API}${path}`));
    for (const [name, value] of Object.entries(fields)) {
      test = test.field(name, value);
    }
    return this.keep(test);
  }

  raw(path: string): request.Test {
    return this.prepare(request(this.app).get(`${API}${path}`));
  }

  // A POST whose body is read as text, for event streams.
  postText(path: string, body?: object): request.Test {
    return this.prepare(request(this.app).post(`${API}${path}`))
      .send(body)
      .buffer(true)
      .parse((response, done) => {
        let text = "";
        response.setEncoding("utf8");
        response.on("data", (chunk: string) => {
          text += chunk;
        });
        response.on("end", () => {
          done(null, text);
        });
      });
  }
}

export function mailsTo(ctx: AuthTestApp, to: string, template: MailTemplate) {
  return ctx.fakes.mailer.sent.filter(
    (mail) => mail.template === template && mail.to.toLowerCase() === to.toLowerCase(),
  );
}

export async function latestToken(
  ctx: AuthTestApp,
  to: string,
  template: "verify_email" | "reset_password",
): Promise<string> {
  await ctx.core.jobs.runUntilIdle();
  const mail = mailsTo(ctx, to, template).at(-1);
  const data = z
    .object({ verify_url: z.string().optional(), reset_url: z.string().optional() })
    .optional()
    .parse(mail?.data);
  const url = data?.verify_url ?? data?.reset_url;
  expect(url, `a ${template} mail to ${to}`).toBeDefined();
  const [, token] = (url ?? "").split("#token=");
  return token ?? "";
}

export async function signUpAndSignIn(
  ctx: AuthTestApp,
  email: string,
  browser = ctx.agent(),
): Promise<Browser> {
  expect((await browser.post("/auth/accounts", { email, password: PASSWORD })).status).toBe(202);
  expect((await browser.post("/auth/sessions", { email, password: PASSWORD })).status).toBe(201);
  return browser;
}

export async function verifiedArtist(
  ctx: AuthTestApp,
  email: string,
  browser = ctx.agent(),
): Promise<Browser> {
  await signUpAndSignIn(ctx, email, browser);
  const token = await latestToken(ctx, email, "verify_email");
  expect((await browser.post("/auth/email-verifications", { token })).status).toBe(200);
  return browser;
}

export function expectProblem(response: ApiResponse, status: number, code: string): void {
  expect({ status: response.status, code: fieldOf(response, "code") }).toEqual({ status, code });
  expect(response.headers["content-type"]).toContain("application/problem+json");
}
