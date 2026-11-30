import { Router } from "express";
import { API_BASE_PATH, songParams, takeParams, takePatch } from "@barz/shared";
import { parseParamsOrNotFound } from "../../core/http/params.js";
import { methodNotAllowed } from "../../core/http/problem.js";
import { getRequestUser } from "../../core/http/session.js";
import { registerAudioSubject } from "../analysis/index.js";
import { registerUserDataDeleter } from "../auth/user-data.js";
import { registerBeatUsageCounter } from "../beats/index.js";
import { registerDashboardSource } from "../dashboard/links.js";
import type { ModuleRouterFactory } from "../index.js";
import { registerHistorySource, registerSongDataDeleter } from "../songs/index.js";
import { recordingsModule } from "./index.js";

const HOUR_MS = 60 * 60 * 1000;
const UPLOAD_POLICY = { name: "take_upload", limit: 60, window_ms: HOUR_MS };

export const createRecordingsRouter: ModuleRouterFactory = (core) => {
  const { repo, takes } = recordingsModule(core);
  registerAudioSubject(core, "take", takes.adapter);
  registerBeatUsageCounter(core, "takes", (userId, beatId) => repo.countForBeat(userId, beatId));
  registerSongDataDeleter(core, "recordings", (userId, songId) =>
    takes.deleteAllForSong(userId, songId),
  );
  registerUserDataDeleter(core, "recordings", (userId) => takes.deleteAllForUser(userId));
  registerHistorySource(core, "take", async (userId, songId, page) =>
    (await repo.pageForSong(userId, songId, page.before, page.limit)).map((take) => ({
      type: "take" as const,
      id: take.id,
      at: take.created_at.toISOString(),
      take_id: take.id,
      name: take.name,
      role: take.role,
      duration_ms: take.duration_ms,
      status: take.status,
    })),
  );
  registerDashboardSource(core, "takes", {
    count: (userId) => repo.countForUser(userId),
    recent: async (userId, limit) =>
      (await repo.recent(userId, limit)).map((take) => ({
        type: "take" as const,
        id: take.id,
        at: take.created_at.toISOString(),
        take_id: take.id,
        name: take.name,
        role: take.role,
        duration_ms: take.duration_ms,
        status: take.status,
        song_id: take.song_id,
      })),
  });

  const uploadLimit = core.rateLimit(UPLOAD_POLICY, { key: (req) => getRequestUser(req).id });
  const songIdOf = (params: unknown) => parseParamsOrNotFound(songParams, params).song_id;
  const takeIdOf = (params: unknown) => parseParamsOrNotFound(takeParams, params).take_id;

  const router = Router();
  router
    .route("/songs/:song_id/takes")
    .get(async (req, res) => {
      res.json(await takes.list(getRequestUser(req).id, songIdOf(req.params), req.query));
    })
    .post(uploadLimit, async (req, res) => {
      const take = await takes.create(req, getRequestUser(req).id, songIdOf(req.params));
      res.status(201).location(`${API_BASE_PATH}/takes/${take.id}`).json(take);
    })
    .all(methodNotAllowed(["GET", "HEAD", "POST"]));
  router
    .route("/takes/:take_id")
    .get(async (req, res) => {
      res.json(await takes.get(getRequestUser(req).id, takeIdOf(req.params)));
    })
    .patch(async (req, res) => {
      const takeId = takeIdOf(req.params);
      res.json(await takes.patch(getRequestUser(req).id, takeId, takePatch.parse(req.body ?? {})));
    })
    .delete(async (req, res) => {
      await takes.remove(getRequestUser(req).id, takeIdOf(req.params));
      res.status(204).end();
    })
    .all(methodNotAllowed(["GET", "HEAD", "PATCH", "DELETE"]));
  router
    .route("/takes/:take_id/processing")
    .post(async (req, res) => {
      res
        .status(202)
        .json({ job: await takes.retryProcessing(getRequestUser(req).id, takeIdOf(req.params)) });
    })
    .all(methodNotAllowed(["POST"]));
  return router;
};
