import { Router } from "express";
import { API_BASE_PATH, beatMatchQuery, beatParams, beatPatch, songParams } from "@barz/shared";
import { parseParamsOrNotFound } from "../../core/http/params.js";
import { methodNotAllowed } from "../../core/http/problem.js";
import { getRequestUser } from "../../core/http/session.js";
import { registerAudioSubject } from "../analysis/index.js";
import { registerUserDataDeleter } from "../auth/user-data.js";
import type { ModuleRouterFactory } from "../index.js";
import { registerBeatLibrary } from "../songs/index.js";
import { beatsModule } from "./index.js";

const HOUR_MS = 60 * 60 * 1000;
const UPLOAD_POLICY = { name: "beat_upload", limit: 30, window_ms: HOUR_MS };
const AI_RANK_POLICY = { name: "beat_ai_rank", limit: 20, window_ms: HOUR_MS };

export const createBeatsRouter: ModuleRouterFactory = (core) => {
  const { beats, matches } = beatsModule(core);
  registerAudioSubject(core, "beat", beats.adapter);
  registerBeatLibrary(core, beats.library);
  registerUserDataDeleter(core, "beats", (userId) => beats.deleteAllForUser(userId));

  const perUser = (policy: typeof UPLOAD_POLICY) =>
    core.rateLimit(policy, { key: (req) => getRequestUser(req).id });
  const beatIdOf = (params: unknown) => parseParamsOrNotFound(beatParams, params).beat_id;
  const songIdOf = (params: unknown) => parseParamsOrNotFound(songParams, params).song_id;

  const router = Router();
  router
    .route("/beats")
    .get(async (req, res) => {
      res.json(await beats.list(getRequestUser(req).id, req.query));
    })
    .post(perUser(UPLOAD_POLICY), async (req, res) => {
      const beat = await beats.upload(req, getRequestUser(req).id);
      res.status(201).location(`${API_BASE_PATH}/beats/${beat.id}`).json(beat);
    })
    .all(methodNotAllowed(["GET", "HEAD", "POST"]));
  router
    .route("/beats/tags")
    .get(async (req, res) => {
      res.json(await beats.tags(getRequestUser(req).id));
    })
    .all(methodNotAllowed(["GET", "HEAD"]));
  router
    .route("/beats/:beat_id")
    .get(async (req, res) => {
      res.json(await beats.get(getRequestUser(req).id, beatIdOf(req.params)));
    })
    .patch(async (req, res) => {
      const beatId = beatIdOf(req.params);
      res.json(await beats.patch(getRequestUser(req).id, beatId, beatPatch.parse(req.body ?? {})));
    })
    .delete(async (req, res) => {
      await beats.remove(getRequestUser(req).id, beatIdOf(req.params));
      res.status(204).end();
    })
    .all(methodNotAllowed(["GET", "HEAD", "PATCH", "DELETE"]));
  router
    .route("/beats/:beat_id/processing")
    .post(async (req, res) => {
      const job = await beats.retryProcessing(getRequestUser(req).id, beatIdOf(req.params));
      res.status(202).json({ job });
    })
    .all(methodNotAllowed(["POST"]));
  router
    .route("/songs/:song_id/beat-matches")
    .get(async (req, res) => {
      const { limit } = beatMatchQuery.parse(req.query);
      res.json(await matches.matches(getRequestUser(req).id, songIdOf(req.params), limit));
    })
    .all(methodNotAllowed(["GET", "HEAD"]));
  router
    .route("/songs/:song_id/beat-matches/ai-rank")
    .post(perUser(AI_RANK_POLICY), async (req, res) => {
      res.json(await matches.aiRank(getRequestUser(req).id, songIdOf(req.params)));
    })
    .all(methodNotAllowed(["POST"]));
  return router;
};
