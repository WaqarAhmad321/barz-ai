import type { CoreServices } from "../../app.js";
import { AppError, UnauthenticatedError } from "../../core/http/errors.js";
import type { ProfileService } from "../profile/profile.service.js";
import { AUTH_POLICIES } from "./auth.policies.js";
import type { AuthRepository, UserWithHash } from "./auth.repository.js";
import { verifyPassword } from "./passwords.js";
import type { SessionCookie } from "./session-cookie.js";

export interface AuthLinks {
  verify(token: string): string;
  reset(token: string): string;
  sign_in: string;
  reset_request: string;
}

export interface AuthContext {
  core: CoreServices;
  repo: AuthRepository;
  cookie: SessionCookie;
  links: AuthLinks;
  profiles: ProfileService;
  dummyHash: Promise<string>;
}

// Tokens ride in the fragment, so they never reach a server log or a Referer header.
export function authLinks(appOrigin: string): AuthLinks {
  return {
    verify: (token) => `${appOrigin}/verify-email#token=${token}`,
    reset: (token) => `${appOrigin}/reset-password#token=${token}`,
    sign_in: `${appOrigin}/sign-in`,
    reset_request: `${appOrigin}/forgot-password`,
  };
}

export function tokenInvalid(): AppError {
  return new AppError(
    "token_invalid",
    "This link has expired or was already used. Ask for a new one.",
  );
}

// Change password and delete account both re-check the password, five failures per 15 minutes.
export async function recheckPassword(
  ctx: AuthContext,
  userId: string,
  password: string,
  field: string,
): Promise<UserWithHash> {
  await ctx.core.limits.check(AUTH_POLICIES.password_recheck, userId);
  const user = await ctx.repo.users.findByIdWithHash(userId);
  if (user?.status !== "active") {
    throw new UnauthenticatedError();
  }
  if (!(await verifyPassword(user.password_hash, password))) {
    await ctx.core.limits.hit(AUTH_POLICIES.password_recheck, userId);
    const message = "That password isn't right. Try again.";
    throw new AppError("password_incorrect", message, {
      extensions: { errors: { [field]: [message] } },
    });
  }
  return user;
}
