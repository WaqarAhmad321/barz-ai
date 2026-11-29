import { Router } from "express";
import { findRequestUser } from "../../core/http/session.js";
import { methodNotAllowed } from "../../core/http/problem.js";
import { clientIpKey } from "../../core/rate-limit/rate-limit.middleware.js";
import { registerUserDataDeleter } from "../auth/user-data.js";
import type { ModuleRouterFactory } from "../index.js";
import { createProfileController } from "./profile.controller.js";
import { createProfileSeeder } from "./profile.seed.js";
import { createProfileService } from "./profile.service.js";

const AVATAR_UPLOAD_POLICY = { name: "avatar_upload", limit: 20, window_ms: 60 * 60 * 1000 };

export const createProfileRouter: ModuleRouterFactory = (core) => {
  const profiles = createProfileService(core);
  const controller = createProfileController(profiles);
  registerUserDataDeleter(core, "profile", (userId) => profiles.deleteAllForUser(userId));
  core.addSeeder("profile", createProfileSeeder(profiles));

  const avatarUploadLimit = core.rateLimit(AVATAR_UPLOAD_POLICY, {
    key: (req) => findRequestUser(req)?.id ?? `ip:${clientIpKey(req)}`,
  });

  const router = Router();
  router
    .route("/me/profile")
    .get(controller.get)
    .patch(controller.update)
    .all(methodNotAllowed(["GET", "HEAD", "PATCH"]));
  router
    .route("/me/avatar")
    .put(avatarUploadLimit, controller.uploadAvatar)
    .delete(controller.removeAvatar)
    .all(methodNotAllowed(["PUT", "DELETE"]));
  return router;
};
