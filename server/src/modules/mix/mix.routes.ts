import { Router, type Request } from "express";
import {
  API_BASE_PATH,
  ifMatchHeader,
  mixCreateRequest,
  mixPatch,
  songParams,
  trackCreateRequest,
  trackParams,
  trackPatch,
} from "@barz/shared";
import { AppError } from "../../core/http/errors.js";
import { parseParamsOrNotFound } from "../../core/http/params.js";
import { methodNotAllowed } from "../../core/http/problem.js";
import { getRequestUser } from "../../core/http/session.js";
import { registerUserDataDeleter } from "../auth/user-data.js";
import type { ModuleRouterFactory } from "../index.js";
import { registerMixTakeHooks } from "../recordings/index.js";
import { registerSongDataDeleter } from "../songs/index.js";
import { mixModule } from "./index.js";

const QUOTED_REVISION = /^"(\d+)"$/u;

// Every change names the revision it was based on in If-Match; without one it's 428.
function revisionOf(req: Request): number {
  const header = ifMatchHeader.parse({ "If-Match": req.get("If-Match") })["If-Match"];
  const match = header === undefined ? null : QUOTED_REVISION.exec(header);
  if (match?.[1] === undefined) {
    throw new AppError(
      "revision_required",
      'Send If-Match with the mix revision you edited, like "7", then try again.',
    );
  }
  return Number(match[1]);
}

const mixPath = (songId: string) => `${API_BASE_PATH}/songs/${songId}/mix`;

export const createMixRouter: ModuleRouterFactory = (core) => {
  const { mixes } = mixModule(core);
  registerMixTakeHooks(core, {
    countMixesUsingTake: (userId, takeId) => mixes.countMixesUsingTake(userId, takeId),
    removeTakeFromMix: (userId, takeId) => mixes.removeTakeFromMix(userId, takeId),
  });
  registerSongDataDeleter(core, "mix", (userId, songId) => mixes.deleteAllForSong(userId, songId));
  registerUserDataDeleter(core, "mix", (userId) => mixes.deleteAllForUser(userId));

  const router = Router();
  router
    .route("/mix/presets")
    .get(async (_req, res) => {
      res.json(await mixes.presets());
    })
    .all(methodNotAllowed(["GET", "HEAD"]));

  router
    .route("/songs/:song_id/mix")
    .get(async (req, res) => {
      const { song_id } = parseParamsOrNotFound(songParams, req.params);
      res.json(await mixes.get(getRequestUser(req).id, song_id));
    })
    .post(async (req, res) => {
      const { song_id } = parseParamsOrNotFound(songParams, req.params);
      const body = mixCreateRequest.parse(req.body ?? {});
      const created = await mixes.create(getRequestUser(req).id, song_id, body);
      res.status(201).location(mixPath(song_id)).json(created);
    })
    .patch(async (req, res) => {
      const { song_id } = parseParamsOrNotFound(songParams, req.params);
      const revision = revisionOf(req);
      const patch = mixPatch.parse(req.body);
      res.json(await mixes.patch(getRequestUser(req).id, song_id, revision, patch));
    })
    .all(methodNotAllowed(["GET", "HEAD", "POST", "PATCH"]));

  router
    .route("/songs/:song_id/mix/tracks")
    .post(async (req, res) => {
      const { song_id } = parseParamsOrNotFound(songParams, req.params);
      const revision = revisionOf(req);
      const { take_id } = trackCreateRequest.parse(req.body);
      const updated = await mixes.addTrack(getRequestUser(req).id, song_id, revision, take_id);
      const track = updated.tracks.find((item) => item.take_id === take_id);
      res
        .status(201)
        .location(`${mixPath(song_id)}/tracks/${track?.id ?? ""}`)
        .json(updated);
    })
    .all(methodNotAllowed(["POST"]));

  router
    .route("/songs/:song_id/mix/tracks/:track_id")
    .patch(async (req, res) => {
      const { song_id, track_id } = parseParamsOrNotFound(trackParams, req.params);
      const revision = revisionOf(req);
      const patch = trackPatch.parse(req.body);
      res.json(await mixes.patchTrack(getRequestUser(req).id, song_id, revision, track_id, patch));
    })
    .delete(async (req, res) => {
      const { song_id, track_id } = parseParamsOrNotFound(trackParams, req.params);
      const revision = revisionOf(req);
      await mixes.removeTrack(getRequestUser(req).id, song_id, revision, track_id);
      res.status(204).end();
    })
    .all(methodNotAllowed(["PATCH", "DELETE"]));

  router
    .route("/songs/:song_id/mix/tracks/:track_id/auto")
    .post(async (req, res) => {
      const { song_id, track_id } = parseParamsOrNotFound(trackParams, req.params);
      const revision = revisionOf(req);
      res.json(await mixes.rerunAuto(getRequestUser(req).id, song_id, revision, track_id));
    })
    .all(methodNotAllowed(["POST"]));

  return router;
};
