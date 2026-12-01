import type { Request, Response } from "express";
import { type CurrentAccount, type SessionPage, type SignInRequest } from "@barz/shared";
import { AppError, NotFoundError, ValidationError } from "../../core/http/errors.js";
import type { SessionLoader } from "../../core/http/session.js";
import { clientIpKey } from "../../core/rate-limit/rate-limit.middleware.js";
import type { AuthContext } from "./auth.context.js";
import { toCurrentAccount, toSessionDto } from "./auth.dto.js";
import { AUTH_POLICIES } from "./auth.policies.js";
import type { SessionCursor } from "./auth.repository.js";
import { boundedUserAgent, deviceLabel } from "./device-label.js";
import { emailRateKey, normalizeEmail } from "./emails.js";
import { hashNeedsUpgrade, hashPassword, verifyPassword } from "./passwords.js";
import { clearCookieOptions, readCookie } from "./session-cookie.js";
import {
  needsTouch,
  newSessionTimes,
  SESSIONS_PER_USER_MAX,
  slidingExpiry,
} from "./session-expiry.js";
import { hashWellFormedToken, issueToken } from "./tokens.js";

export interface RequestSession {
  session_id: string;
  user_id: string;
}

export interface NewSessionToken {
  session_id: string;
  token: string;
}

export interface SignedIn {
  account: CurrentAccount;
  session_id: string;
}

const requestSessions = new WeakMap<Request, RequestSession>();
const CURSOR_SEPARATOR = ".";
const OBJECT_ID = /^[0-9a-f]{24}$/;

export function currentSessionOf(req: Request): RequestSession | null {
  return requestSessions.get(req) ?? null;
}

function invalidCredentials(): AppError {
  return new AppError("invalid_credentials", "Email or password is incorrect.");
}

export function encodeSessionCursor(cursor: SessionCursor): string {
  return Buffer.from(
    `${String(cursor.last_used_at.getTime())}${CURSOR_SEPARATOR}${cursor.id}`,
    "utf8",
  ).toString("base64url");
}

export function decodeSessionCursor(value: string): SessionCursor | null {
  const [millis, id, ...rest] = Buffer.from(value, "base64url")
    .toString("utf8")
    .split(CURSOR_SEPARATOR);
  const time = Number(millis);
  if (rest.length > 0 || id === undefined || !OBJECT_ID.test(id) || !Number.isSafeInteger(time)) {
    return null;
  }
  return { last_used_at: new Date(time), id };
}

export function createSessionsService(ctx: AuthContext) {
  const { core, repo, cookie } = ctx;
  const { limits, clock } = core;

  function cookieToken(req: Request): string | null {
    return readCookie(req.headers.cookie, cookie.name);
  }

  function setCookie(res: Response, token: string): void {
    res.cookie(cookie.name, token, cookie.options);
  }

  function clearCookie(res: Response): void {
    res.clearCookie(cookie.name, clearCookieOptions(cookie));
  }

  async function createSession(
    userId: string,
    userAgent: string | undefined,
  ): Promise<NewSessionToken> {
    const { token, token_hash } = issueToken();
    const session_id = await repo.sessions.insert({
      ...newSessionTimes(clock.now()),
      user_id: userId,
      token_hash,
      user_agent: boundedUserAgent(userAgent),
      device_label: deviceLabel(userAgent),
    });
    await repo.sessions.keepNewest(userId, SESSIONS_PER_USER_MAX);
    return { session_id, token };
  }

  async function revokeCookieSession(req: Request): Promise<void> {
    const token = cookieToken(req);
    const tokenHash = token === null ? null : hashWellFormedToken(token);
    if (tokenHash !== null) {
      await repo.sessions.deleteByTokenHash(tokenHash);
    }
  }

  const loader: SessionLoader = async (req, res) => {
    const token = cookieToken(req);
    if (token === null) {
      return null;
    }
    const tokenHash = hashWellFormedToken(token);
    const now = clock.now();
    const resolved = tokenHash === null ? null : await repo.sessions.resolve(tokenHash, now);
    if (resolved === null) {
      clearCookie(res);
      return null;
    }
    if (needsTouch(resolved.last_used_at, now)) {
      await repo.sessions.touch(
        resolved.session_id,
        now,
        slidingExpiry(now, resolved.absolute_expires_at),
      );
    }
    requestSessions.set(req, { session_id: resolved.session_id, user_id: resolved.user_id });
    return { id: resolved.user_id, email_verified: resolved.email_verified };
  };

  async function signIn(req: Request, res: Response, body: SignInRequest): Promise<SignedIn> {
    const emailKey = emailRateKey(normalizeEmail(body.email));
    const ip = clientIpKey(req);
    const emailIpKey = `${emailKey}:${ip}`;
    await limits.check(AUTH_POLICIES.login_ip, ip);
    await limits.check(AUTH_POLICIES.login_email_ip, emailIpKey);
    await limits.check(AUTH_POLICIES.login_email, emailKey);

    const user = await repo.users.findByEmail(normalizeEmail(body.email));
    const passwordMatches = await verifyPassword(
      user?.password_hash ?? (await ctx.dummyHash),
      body.password,
    );
    if (user?.status !== "active" || !passwordMatches) {
      await limits.hit(AUTH_POLICIES.login_ip, ip);
      await limits.hit(AUTH_POLICIES.login_email_ip, emailIpKey);
      await limits.hit(AUTH_POLICIES.login_email, emailKey);
      throw invalidCredentials();
    }
    await limits.reset(AUTH_POLICIES.login_email_ip, emailIpKey);

    const upgradedHash = hashNeedsUpgrade(user.password_hash)
      ? await hashPassword(body.password)
      : null;
    await revokeCookieSession(req);
    const { session_id, token } = await createSession(user.id, req.headers["user-agent"]);
    await repo.users.recordSignIn(user.id, clock.now(), upgradedHash);
    setCookie(res, token);
    return { account: toCurrentAccount(user, await ctx.profiles.getSummary(user.id)), session_id };
  }

  async function signOut(req: Request, res: Response): Promise<void> {
    await revokeCookieSession(req);
    clearCookie(res);
  }

  async function list(
    req: Request,
    userId: string,
    limit: number,
    cursor: string | undefined,
  ): Promise<SessionPage> {
    const after = cursor === undefined ? null : decodeSessionCursor(cursor);
    if (cursor !== undefined && after === null) {
      throw new ValidationError({ cursor: ["Must be a cursor returned by a previous page."] });
    }
    const rows = await repo.sessions.listPage(userId, clock.now(), limit + 1, after);
    const page = rows.slice(0, limit);
    const last = page.at(-1);
    const currentId = currentSessionOf(req)?.session_id ?? null;
    return {
      items: page.map((session) => toSessionDto(session, currentId)),
      next_cursor:
        rows.length > limit && last !== undefined
          ? encodeSessionCursor({ last_used_at: last.last_used_at, id: last.id })
          : null,
    };
  }

  async function revoke(
    req: Request,
    res: Response,
    userId: string,
    sessionId: string,
  ): Promise<void> {
    if (!(await repo.sessions.deleteOne(userId, sessionId))) {
      throw new NotFoundError();
    }
    if (currentSessionOf(req)?.session_id === sessionId) {
      clearCookie(res);
    }
  }

  async function signOutEverywhere(res: Response, userId: string): Promise<void> {
    await repo.sessions.deleteAllForUser(userId);
    clearCookie(res);
  }

  return {
    loader,
    createSession,
    setCookie,
    clearCookie,
    signIn,
    signOut,
    list,
    revoke,
    signOutEverywhere,
  };
}

export type SessionsService = ReturnType<typeof createSessionsService>;
