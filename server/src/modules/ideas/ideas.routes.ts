import { Router } from "express";
import { API_BASE_PATH, ideaCreateRequest, ideaListQuery, ideaParams } from "@barz/shared";
import { parseParamsOrNotFound } from "../../core/http/params.js";
import { methodNotAllowed } from "../../core/http/problem.js";
import { getRequestUser } from "../../core/http/session.js";
import { registerUserDataDeleter } from "../auth/user-data.js";
import type { ModuleRouterFactory } from "../index.js";
import { ideasModule } from "./index.js";

const WRITE_POLICY = { name: "idea_write", limit: 60, window_ms: 60 * 60 * 1000 };

export const createIdeasRouter: ModuleRouterFactory = (core) => {
  const ideas = ideasModule(core);
  registerUserDataDeleter(core, "ideas", (userId) => ideas.deleteAllForUser(userId));

  const writeLimit = core.rateLimit(WRITE_POLICY, { key: (req) => getRequestUser(req).id });
  const ideaIdOf = (params: unknown) => parseParamsOrNotFound(ideaParams, params).idea_id;

  const router = Router();
  router
    .route("/ideas")
    .get(async (req, res) => {
      res.json(await ideas.list(getRequestUser(req).id, ideaListQuery.parse(req.query)));
    })
    .post(writeLimit, async (req, res) => {
      const body = ideaCreateRequest.parse(req.body);
      const saved = await ideas.createIdea(getRequestUser(req).id, { ...body, source: "web" });
      res.status(201).location(`${API_BASE_PATH}/ideas/${saved.id}`).json(saved);
    })
    .all(methodNotAllowed(["GET", "HEAD", "POST"]));
  router
    .route("/ideas/:idea_id")
    .delete(async (req, res) => {
      await ideas.remove(getRequestUser(req).id, ideaIdOf(req.params));
      res.status(204).end();
    })
    .all(methodNotAllowed(["DELETE"]));
  router
    .route("/ideas/:idea_id/song")
    .post(writeLimit, async (req, res) => {
      const started = await ideas.startSong(getRequestUser(req).id, ideaIdOf(req.params));
      res.status(201).location(`${API_BASE_PATH}/songs/${started.song_id}`).json(started);
    })
    .all(methodNotAllowed(["POST"]));
  return router;
};
