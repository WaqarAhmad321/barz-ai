import type { Request, Response } from "express";
import type {
  CurrentAccount,
  PasswordChange,
  PasswordReset,
  PasswordResetRequest,
  SignUpRequest,
  VerificationResent,
} from "@barz/shared";
import type { ClientSession } from "mongoose";
import {
  ConflictError,
  RateLimitedError,
  UnauthenticatedError,
  ValidationError,
} from "../../core/http/errors.js";
import { recheckPassword, tokenInvalid, type AuthContext } from "./auth.context.js";
import { toCurrentAccount } from "./auth.dto.js";
import { AUTH_POLICIES } from "./auth.policies.js";
import { isDuplicateKeyError, type UserRecord } from "./auth.repository.js";
import { emailRateKey, normalizeEmail } from "./emails.js";
import { hashPassword, passwordProblems } from "./passwords.js";
import type { SessionsService } from "./sessions.service.js";
import { hashWellFormedToken, issueToken } from "./tokens.js";

const VERIFY_TOKEN_HOURS = 24;
const RESET_TOKEN_MINUTES = 30;
const MS_PER_MINUTE = 60_000;
const MS_PER_HOUR = 60 * MS_PER_MINUTE;

function refuseWeakPassword(field: string, password: string, email: string): void {
  const problems = passwordProblems(password, email);
  if (problems.length > 0) {
    throw new ValidationError({ [field]: problems });
  }
}

export function createAccountsService(ctx: AuthContext, sessions: SessionsService) {
  const { core, repo, links } = ctx;
  const { clock, limits } = core;

  async function queueVerification(user: UserRecord, session: ClientSession): Promise<void> {
    const now = clock.now();
    const { token, token_hash } = issueToken();
    await repo.tokens.replace(
      user.id,
      "verify_email",
      token_hash,
      now,
      new Date(now.getTime() + VERIFY_TOKEN_HOURS * MS_PER_HOUR),
    );
    await core.email.queueEmail(
      "verify_email",
      user.email,
      { verify_url: links.verify(token), expires_in_hours: VERIFY_TOKEN_HOURS },
      user.id,
      { session },
    );
  }

  // A registered address gets a short note instead of a link; beyond three an hour, nothing.
  async function notifyExistingAccount(user: UserRecord): Promise<void> {
    if (user.status !== "active") {
      return;
    }
    try {
      await limits.hit(AUTH_POLICIES.signup_email_notice, emailRateKey(user.email_normalized));
    } catch (error) {
      if (error instanceof RateLimitedError) {
        return;
      }
      throw error;
    }
    await core.email.queueEmail(
      "account_exists",
      user.email,
      { sign_in_url: links.sign_in, reset_request_url: links.reset_request },
      user.id,
    );
  }

  async function signUp(body: SignUpRequest): Promise<void> {
    refuseWeakPassword("password", body.password, body.email);
    const emailNormalized = normalizeEmail(body.email);
    const passwordHash = await hashPassword(body.password);
    const existing = await repo.users.findByEmail(emailNormalized);
    if (existing !== null) {
      await notifyExistingAccount(existing);
      return;
    }
    try {
      await core.withTransaction(async (session) => {
        const user = await repo.users.insert({
          email: body.email,
          email_normalized: emailNormalized,
          password_hash: passwordHash,
          email_verified_at: null,
          now: clock.now(),
        });
        await queueVerification(user, session);
      });
    } catch (error) {
      if (!isDuplicateKeyError(error)) {
        throw error;
      }
      const raced = await repo.users.findByEmail(emailNormalized);
      if (raced !== null) {
        await notifyExistingAccount(raced);
      }
    }
  }

  async function verifyEmail(token: string): Promise<void> {
    const tokenHash = hashWellFormedToken(token);
    if (tokenHash === null) {
      throw tokenInvalid();
    }
    await core.withTransaction(async () => {
      const now = clock.now();
      const userId = await repo.tokens.consume(tokenHash, "verify_email", now);
      const user = userId === null ? null : await repo.users.findById(userId);
      if (user?.status !== "active") {
        throw tokenInvalid();
      }
      await repo.users.markVerified(user.id, now);
    });
  }

  async function resendVerification(userId: string): Promise<VerificationResent> {
    const user = await repo.users.findById(userId);
    if (user?.status !== "active") {
      throw new UnauthenticatedError();
    }
    if (user.email_verified_at !== null) {
      throw new ConflictError("email_already_verified", "Your email is already verified.");
    }
    await limits.check(AUTH_POLICIES.verify_resend_cooldown, userId);
    await limits.check(AUTH_POLICIES.verify_resend_daily, userId);
    await limits.hit(AUTH_POLICIES.verify_resend_cooldown, userId);
    await limits.hit(AUTH_POLICIES.verify_resend_daily, userId);
    await core.withTransaction((session) => queueVerification(user, session));
    const availableAt = clock.now().getTime() + AUTH_POLICIES.verify_resend_cooldown.window_ms;
    return { resend_available_at: new Date(availableAt).toISOString() };
  }

  async function requestPasswordReset(body: PasswordResetRequest): Promise<void> {
    const emailNormalized = normalizeEmail(body.email);
    await limits.hit(AUTH_POLICIES.reset_request_email, emailRateKey(emailNormalized));
    const user = await repo.users.findByEmail(emailNormalized);
    if (user?.status !== "active") {
      return;
    }
    await core.withTransaction(async (session) => {
      const now = clock.now();
      const { token, token_hash } = issueToken();
      await repo.tokens.replace(
        user.id,
        "reset_password",
        token_hash,
        now,
        new Date(now.getTime() + RESET_TOKEN_MINUTES * MS_PER_MINUTE),
      );
      await core.email.queueEmail(
        "reset_password",
        user.email,
        { reset_url: links.reset(token), expires_in_minutes: RESET_TOKEN_MINUTES },
        user.id,
        { session },
      );
    });
  }

  function queuePasswordChanged(user: UserRecord, session: ClientSession) {
    return core.email.queueEmail(
      "password_changed",
      user.email,
      { changed_at: clock.now().toISOString(), reset_request_url: links.reset_request },
      user.id,
      { session },
    );
  }

  // The token is only read until the new password passes, so a weak password keeps the link usable.
  async function resetPassword(body: PasswordReset): Promise<void> {
    const tokenHash = hashWellFormedToken(body.token);
    const userId =
      tokenHash === null ? null : await repo.tokens.find(tokenHash, "reset_password", clock.now());
    const user = userId === null ? null : await repo.users.findById(userId);
    if (tokenHash === null || user?.status !== "active") {
      throw tokenInvalid();
    }
    refuseWeakPassword("new_password", body.new_password, user.email);
    const passwordHash = await hashPassword(body.new_password);
    await core.withTransaction(async (session) => {
      const now = clock.now();
      if ((await repo.tokens.consume(tokenHash, "reset_password", now)) !== user.id) {
        throw tokenInvalid();
      }
      await repo.users.setPassword(user.id, passwordHash, now, { mark_verified: true });
      await repo.sessions.deleteAllForUser(user.id);
      await repo.tokens.deleteForUser(user.id, "reset_password");
      await queuePasswordChanged(user, session);
    });
  }

  async function changePassword(
    req: Request,
    res: Response,
    userId: string,
    body: PasswordChange,
  ): Promise<void> {
    const user = await recheckPassword(ctx, userId, body.current_password, "current_password");
    refuseWeakPassword("new_password", body.new_password, user.email);
    const passwordHash = await hashPassword(body.new_password);
    const fresh = await core.withTransaction(async (session) => {
      await repo.users.setPassword(user.id, passwordHash, clock.now(), { mark_verified: false });
      await repo.sessions.deleteAllForUser(user.id);
      const created = await sessions.createSession(user.id, req.headers["user-agent"]);
      await repo.tokens.deleteForUser(user.id, "reset_password");
      await queuePasswordChanged(user, session);
      return created;
    });
    sessions.setCookie(res, fresh.token);
  }

  async function currentAccount(userId: string): Promise<CurrentAccount> {
    const user = await repo.users.findById(userId);
    if (user?.status !== "active") {
      throw new UnauthenticatedError();
    }
    return toCurrentAccount(user, await ctx.profiles.getSummary(userId));
  }

  async function ensureVerifiedAccount(email: string, password: string): Promise<UserRecord> {
    const emailNormalized = normalizeEmail(email);
    const existing = await repo.users.findByEmail(emailNormalized);
    const passwordHash = await hashPassword(password);
    if (existing !== null) {
      await repo.users.setPassword(existing.id, passwordHash, clock.now(), { mark_verified: true });
      return existing;
    }
    return repo.users.insert({
      email,
      email_normalized: emailNormalized,
      password_hash: passwordHash,
      email_verified_at: clock.now(),
      now: clock.now(),
    });
  }

  return {
    signUp,
    verifyEmail,
    resendVerification,
    requestPasswordReset,
    resetPassword,
    changePassword,
    currentAccount,
    ensureVerifiedAccount,
  };
}

export type AccountsService = ReturnType<typeof createAccountsService>;
