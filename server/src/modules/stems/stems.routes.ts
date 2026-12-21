import { Router } from "express";
import {
  API_BASE_PATH,
  stemBeatRequest,
  stemSplitFromTake,
  stemSplitListQuery,
  stemSplitParams,
} from "@barz/shared";
import { parseParamsOrNotFound } from "../../core/http/params.js";
import { methodNotAllowed } from "../../core/http/problem.js";
import { getRequestUser } from "../../core/http/session.js";
import { registerUserDataDeleter } from "../auth/user-data.js";
import type { ModuleRouterFactory } from "../index.js";
import { registerSongDataDeleter } from "../songs/index.js";
import { stemsModule } from "./index.js";

export const createStemsRouter: ModuleRouterFactory = (core) => {
  const { jobs, stems } = stemsModule(core);
  jobs.register();
  registerUserDataDeleter(core, "stems", (userId) => stems.deleteAllForUser(userId));
  registerSongDataDeleter(core, "stems", (userId, songId) =>
    stems.deleteAllForSong(userId, songId),
  );

  const splitIdOf = (params: unknown) => parseParamsOrNotFound(stemSplitParams, params).split_id;
  const location = (id: string) => `${API_BASE_PATH}/stem-splits/${id}`;

  const router = Router();
  router
    .route("/stem-splits")
    .get(async (req, res) => {
      res.json(await stems.list(getRequestUser(req).id, stemSplitListQuery.parse(req.query)));
    })
    .post(async (req, res) => {
      const split = await stems.createFromUpload(req, getRequestUser(req).id);
      res.status(201).location(location(split.id)).json(split);
    })
    .all(methodNotAllowed(["GET", "HEAD", "POST"]));
  router
    .route("/stem-splits/from-take")
    .post(async (req, res) => {
      const { take_id } = stemSplitFromTake.parse(req.body);
      const split = await stems.createFromTake(getRequestUser(req).id, take_id);
      res.status(201).location(location(split.id)).json(split);
    })
    .all(methodNotAllowed(["POST"]));
  router
    .route("/stem-splits/:split_id")
    .get(async (req, res) => {
      res.json(await stems.get(getRequestUser(req).id, splitIdOf(req.params)));
    })
    .delete(async (req, res) => {
      await stems.remove(getRequestUser(req).id, splitIdOf(req.params));
      res.status(204).end();
    })
    .all(methodNotAllowed(["GET", "HEAD", "DELETE"]));
  router
    .route("/stem-splits/:split_id/beat")
    .post(async (req, res) => {
      const splitId = splitIdOf(req.params);
      const body = stemBeatRequest.parse(req.body ?? {});
      res.status(202).json({ job: await stems.toBeat(getRequestUser(req).id, splitId, body) });
    })
    .all(methodNotAllowed(["POST"]));
  router
    .route("/stem-splits/:split_id/cleaned-take")
    .post(async (req, res) => {
      const splitId = splitIdOf(req.params);
      res.status(202).json({ job: await stems.toCleanedTake(getRequestUser(req).id, splitId) });
    })
    .all(methodNotAllowed(["POST"]));
  return router;
};
