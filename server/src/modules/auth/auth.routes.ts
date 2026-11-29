import { Router } from "express";
import { methodNotAllowed } from "../../core/http/problem.js";
import { requireUser } from "../../core/http/session.js";
import { clientIpKey } from "../../core/rate-limit/rate-limit.middleware.js";
import { createProfileService } from "../profile/profile.service.js";
import type { AuthModuleFactory } from "../index.js";
import { createAccountsService } from "./accounts.service.js";
import { authLinks, type AuthContext } from "./auth.context.js";
import { createAuthController } from "./auth.controller.js";
import { AUTH_POLICIES } from "./auth.policies.js";
import { createAuthRepository } from "./auth.repository.js";
import { createAuthSeeder, demoCredentialsPath } from "./auth.seed.js";
import { createDeletionService } from "./deletion.service.js";
import { createDummyHash } from "./passwords.js";
import { sessionCookieFor } from "./session-cookie.js";
import { createSessionsService } from "./sessions.service.js";

export const createAuthModule: AuthModuleFactory = (core) => {
  const dummyHash = createDummyHash();
  dummyHash.catch((error: unknown) => {
    core.logger.error({ err: error }, "the dummy password hash could not be made");
  });
  const ctx: AuthContext = {
    core,
    repo: createAuthRepository(core.db),
    cookie: sessionCookieFor(core.config.http.appOrigin),
    links: authLinks(core.config.http.appOrigin),
    profiles: createProfileService(core),
    dummyHash,
  };
  const sessions = createSessionsService(ctx);
  const accounts = createAccountsService(ctx, sessions);
  const deletion = createDeletionService(ctx, sessions);
  deletion.registerDeleteAccountJob();
  core.addSeeder(
    "auth",
    createAuthSeeder(accounts, core.config.env, demoCredentialsPath(core.config.storage.dir)),
  );

  const controller = createAuthController({ accounts, sessions, deletion });
  const perIp = (policy: (typeof AUTH_POLICIES)[keyof typeof AUTH_POLICIES]) =>
    core.rateLimit(policy, { key: clientIpKey });

  const router = Router();
  router
    .route("/auth/accounts")
    .post(perIp(AUTH_POLICIES.signup_ip), controller.signUp)
    .all(methodNotAllowed(["POST"]));
  router
    .route("/auth/email-verifications")
    .post(perIp(AUTH_POLICIES.verify_token_ip), controller.verifyEmail)
    .all(methodNotAllowed(["POST"]));
  router
    .route("/auth/verification-emails")
    .post(requireUser, controller.resendVerification)
    .all(methodNotAllowed(["POST"]));
  router
    .route("/auth/sessions")
    .post(controller.signIn)
    .get(requireUser, controller.listSessions)
    .delete(requireUser, controller.signOutEverywhere)
    .all(methodNotAllowed(["GET", "HEAD", "POST", "DELETE"]));
  router
    .route("/auth/sessions/current")
    .delete(controller.signOut)
    .all(methodNotAllowed(["DELETE"]));
  router
    .route("/auth/sessions/:session_id")
    .delete(requireUser, controller.endSession)
    .all(methodNotAllowed(["DELETE"]));
  router
    .route("/auth/password-reset-requests")
    .post(perIp(AUTH_POLICIES.reset_request_ip), controller.requestPasswordReset)
    .all(methodNotAllowed(["POST"]));
  router
    .route("/auth/password-resets")
    .post(perIp(AUTH_POLICIES.reset_confirm_ip), controller.resetPassword)
    .all(methodNotAllowed(["POST"]));
  router
    .route("/me")
    .get(requireUser, controller.currentAccount)
    .all(methodNotAllowed(["GET", "HEAD"]));
  router
    .route("/me/password")
    .put(requireUser, controller.changePassword)
    .all(methodNotAllowed(["PUT"]));
  router
    .route("/me/deletion")
    .post(requireUser, controller.deleteAccount)
    .all(methodNotAllowed(["POST"]));

  return { router, sessionLoader: sessions.loader };
};
