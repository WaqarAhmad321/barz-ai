import { Router } from "express";
import { methodNotAllowed } from "../../core/http/problem.js";
import { findRequestUser } from "../../core/http/session.js";
import { clientIpKey } from "../../core/rate-limit/rate-limit.middleware.js";
import { registerUserDataDeleter } from "../auth/user-data.js";
import type { ModuleRouterFactory } from "../index.js";
import { songsModule } from "./index.js";
import { createSongsController } from "./songs.controller.js";
import { createSongsSeeder } from "./songs.seed.js";

const MINUTE_MS = 60 * 1000;
const HOUR_MS = 60 * MINUTE_MS;
const DRAFT_SAVE_POLICY = { name: "song_draft_save", limit: 120, window_ms: MINUTE_MS };
const SONG_CREATE_POLICY = { name: "song_create", limit: 60, window_ms: HOUR_MS };
const VERSION_WRITE_POLICY = { name: "song_version_write", limit: 30, window_ms: MINUTE_MS };

export const createSongsRouter: ModuleRouterFactory = (core) => {
  const module = songsModule(core);
  const controller = createSongsController(module);
  module.songs.registerPurgeJob();
  registerUserDataDeleter(core, "songs", (userId) => module.deleteAllForUser(userId));
  core.addSeeder("songs", createSongsSeeder(module));

  const perUser = (policy: { name: string; limit: number; window_ms: number }) =>
    core.rateLimit(policy, {
      key: (req) => findRequestUser(req)?.id ?? `ip:${clientIpKey(req)}`,
    });
  const draftSaveLimit = perUser(DRAFT_SAVE_POLICY);
  const createLimit = perUser(SONG_CREATE_POLICY);
  const versionWriteLimit = perUser(VERSION_WRITE_POLICY);

  const router = Router();
  router
    .route("/songs")
    .get(controller.list)
    .post(createLimit, controller.create)
    .all(methodNotAllowed(["GET", "HEAD", "POST"]));
  router
    .route("/songs/:song_id")
    .get(controller.get)
    .patch(controller.update)
    .delete(controller.remove)
    .all(methodNotAllowed(["GET", "HEAD", "PATCH", "DELETE"]));
  router
    .route("/songs/:song_id/copies")
    .post(createLimit, controller.copy)
    .all(methodNotAllowed(["POST"]));
  router
    .route("/songs/:song_id/draft")
    .get(controller.getDraft)
    .put(draftSaveLimit, controller.saveDraft)
    .all(methodNotAllowed(["GET", "HEAD", "PUT"]));
  router
    .route("/songs/:song_id/versions")
    .get(controller.listVersions)
    .post(versionWriteLimit, controller.createVersion)
    .all(methodNotAllowed(["GET", "HEAD", "POST"]));
  router
    .route("/songs/:song_id/versions/:version_id")
    .get(controller.getVersion)
    .patch(controller.renameVersion)
    .delete(controller.deleteVersion)
    .all(methodNotAllowed(["GET", "HEAD", "PATCH", "DELETE"]));
  router
    .route("/songs/:song_id/versions/:version_id/restore")
    .post(versionWriteLimit, controller.restore)
    .all(methodNotAllowed(["POST"]));
  router
    .route("/songs/:song_id/history")
    .get(controller.getHistory)
    .all(methodNotAllowed(["GET", "HEAD"]));
  return router;
};
