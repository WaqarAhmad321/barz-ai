import { Router, type Request } from "express";
import {
  API_BASE_PATH,
  applyUserPresetRequest,
  ifMatchHeader,
  mixCreateRequest,
  mixPatch,
  renderListQuery,
  renderParams,
  renderPatch,
  renderRequest,
  restoreMixRequest,
  songParams,
  trackCreateRequest,
  trackParams,
  trackPatch,
  userPresetCreateRequest,
  userPresetParams,
} from "@barz/shared";
import { z } from "zod";
import { AppError, ConflictError, ValidationError } from "../../core/http/errors.js";
import { parseParamsOrNotFound } from "../../core/http/params.js";
import { methodNotAllowed } from "../../core/http/problem.js";
import { getRequestUser } from "../../core/http/session.js";
import { registerUserDataDeleter } from "../auth/user-data.js";
import type { ModuleRouterFactory } from "../index.js";
import { registerMixTakeHooks } from "../recordings/index.js";
import { registerBeatUsageCounter } from "../beats/index.js";
import { registerDashboardSource } from "../dashboard/links.js";
import { registerHistorySource, registerSongDataDeleter } from "../songs/index.js";
import { mixModule } from "./index.js";
import type { RenderRecord } from "./renders.repository.js";
import { renderDto } from "./renders.service.js";

const QUOTED_REVISION = /^"(\d+)"$/u;
const MINUTE_MS = 60 * 1000;
const RENDER_POLICY = { name: "mix_render", limit: 30, window_ms: MINUTE_MS };
const FEEDBACK_POLICY = { name: "mix_feedback", limit: 6, window_ms: 60 * MINUTE_MS };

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

const renderCursor = z.object({ at: z.iso.datetime(), id: z.string().regex(/^[0-9a-f]{24}$/u) });

function encodeRenderCursor(cursor: { at: Date; id: string }): string {
  return Buffer.from(JSON.stringify({ at: cursor.at.toISOString(), id: cursor.id })).toString(
    "base64url",
  );
}

function decodeRenderCursor(cursor: string | undefined): { at: Date; id: string } | null {
  if (cursor === undefined) return null;
  let raw: unknown;
  try {
    raw = JSON.parse(Buffer.from(cursor, "base64url").toString("utf8"));
  } catch {
    // An unreadable cursor is the same as a forged one.
  }
  const parsed = renderCursor.safeParse(raw);
  if (!parsed.success) {
    throw new ValidationError({ cursor: ["Must be a cursor returned by a previous page."] });
  }
  return { at: new Date(parsed.data.at), id: parsed.data.id };
}

export const createMixRouter: ModuleRouterFactory = (core) => {
  const { mixes, renders, feedback, userPresets } = mixModule(core);
  renders.registerJobs();
  feedback.register();
  const feedbackLimit = core.rateLimit(FEEDBACK_POLICY, {
    key: (req) => `${getRequestUser(req).id}:${String(req.params.song_id)}`,
  });
  const renderLimit = core.rateLimit(RENDER_POLICY, { key: (req) => getRequestUser(req).id });

  async function renderBody(userId: string, render: RenderRecord) {
    const current =
      render.kind === "master" ? await renders.currentSnapshot(userId, render.song_id) : null;
    const changed =
      current !== null && JSON.stringify(current) !== JSON.stringify(render.mix_snapshot);
    return renderDto(render, changed);
  }
  registerMixTakeHooks(core, {
    countMixesUsingTake: (userId, takeId) => mixes.countMixesUsingTake(userId, takeId),
    async removeTakeFromMix(userId, takeId) {
      await renders.removeTake(userId, takeId);
      await mixes.removeTakeFromMix(userId, takeId);
    },
  });
  registerSongDataDeleter(core, "mix", async (userId, songId) => {
    await renders.deleteAllForSong(userId, songId);
    await mixes.deleteAllForSong(userId, songId);
  });
  registerUserDataDeleter(core, "mix", async (userId) => {
    await renders.deleteAllForUser(userId);
    await mixes.deleteAllForUser(userId);
    await userPresets.deleteAllForUser(userId);
  });
  registerHistorySource(core, "render", (userId, songId, page) =>
    renders.history(userId, songId, page),
  );
  registerDashboardSource(core, "renders", {
    recent: (userId, limit) => renders.recent(userId, limit),
  });
  registerBeatUsageCounter(core, "mixes", (userId, beatId) =>
    renders.countMixesUsingBeat(userId, beatId),
  );

  const router = Router();
  router
    .route("/mix/presets")
    .get(async (_req, res) => {
      res.json(await mixes.presets());
    })
    .all(methodNotAllowed(["GET", "HEAD"]));

  router
    .route("/mix/user-presets")
    .get(async (req, res) => {
      res.json(await userPresets.list(getRequestUser(req).id));
    })
    .post(async (req, res) => {
      const body = userPresetCreateRequest.parse(req.body);
      const saved = await userPresets.create(getRequestUser(req).id, body);
      res.status(201).location(`${API_BASE_PATH}/mix/user-presets/${saved.id}`).json(saved);
    })
    .all(methodNotAllowed(["GET", "HEAD", "POST"]));

  router
    .route("/mix/user-presets/:user_preset_id")
    .delete(async (req, res) => {
      const { user_preset_id } = parseParamsOrNotFound(userPresetParams, req.params);
      await userPresets.remove(getRequestUser(req).id, user_preset_id);
      res.status(204).end();
    })
    .all(methodNotAllowed(["DELETE"]));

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
    .route("/songs/:song_id/mix/tracks/:track_id/apply-preset")
    .post(async (req, res) => {
      const { song_id, track_id } = parseParamsOrNotFound(trackParams, req.params);
      const revision = revisionOf(req);
      const { user_preset_id } = applyUserPresetRequest.parse(req.body);
      const userId = getRequestUser(req).id;
      res.json(await mixes.applyUserPreset(userId, song_id, revision, track_id, user_preset_id));
    })
    .all(methodNotAllowed(["POST"]));

  router
    .route("/songs/:song_id/mix/tracks/:track_id/auto")
    .post(async (req, res) => {
      const { song_id, track_id } = parseParamsOrNotFound(trackParams, req.params);
      const revision = revisionOf(req);
      res.json(await mixes.rerunAuto(getRequestUser(req).id, song_id, revision, track_id));
    })
    .all(methodNotAllowed(["POST"]));

  router
    .route("/songs/:song_id/mix/renders")
    .post(renderLimit, async (req, res) => {
      const userId = getRequestUser(req).id;
      const { song_id } = parseParamsOrNotFound(songParams, req.params);
      const body = renderRequest.parse(req.body);
      const { render, job } = await renders.request(userId, song_id, body);
      const dto = await renderBody(userId, render);
      if (job === null) {
        res.json(dto);
        return;
      }
      res.status(202).location(`${API_BASE_PATH}/renders/${render.id}`).json({ render: dto, job });
    })
    .get(async (req, res) => {
      const userId = getRequestUser(req).id;
      const { song_id } = parseParamsOrNotFound(songParams, req.params);
      const query = renderListQuery.parse(req.query);
      const before = decodeRenderCursor(query.cursor);
      const page = await renders.list(userId, song_id, query.kind, before, query.limit + 1);
      const items = page.slice(0, query.limit);
      const last = items.at(-1);
      res.json({
        items: await Promise.all(items.map((render) => renderBody(userId, render))),
        next_cursor:
          page.length > query.limit && last !== undefined
            ? encodeRenderCursor({ at: last.created_at, id: last.id })
            : null,
      });
    })
    .all(methodNotAllowed(["GET", "HEAD", "POST"]));

  router
    .route("/renders/:render_id")
    .get(async (req, res) => {
      const userId = getRequestUser(req).id;
      const { render_id } = parseParamsOrNotFound(renderParams, req.params);
      res.json(await renderBody(userId, await renders.get(userId, render_id)));
    })
    .patch(async (req, res) => {
      const userId = getRequestUser(req).id;
      const { render_id } = parseParamsOrNotFound(renderParams, req.params);
      const { keep } = renderPatch.parse(req.body);
      const render =
        keep === undefined
          ? await renders.get(userId, render_id)
          : await renders.setKeep(userId, render_id, keep);
      res.json(await renderBody(userId, render));
    })
    .delete(async (req, res) => {
      const userId = getRequestUser(req).id;
      const { render_id } = parseParamsOrNotFound(renderParams, req.params);
      await renders.remove(userId, render_id);
      res.status(204).end();
    })
    .all(methodNotAllowed(["GET", "HEAD", "PATCH", "DELETE"]));

  router
    .route("/songs/:song_id/mix/feedback")
    .post(feedbackLimit, async (req, res) => {
      const { song_id } = parseParamsOrNotFound(songParams, req.params);
      res.status(202).json({ job: await feedback.request(getRequestUser(req).id, song_id) });
    })
    .all(methodNotAllowed(["POST"]));

  router
    .route("/songs/:song_id/mix/restore")
    .post(async (req, res) => {
      const userId = getRequestUser(req).id;
      const { song_id } = parseParamsOrNotFound(songParams, req.params);
      const revision = revisionOf(req);
      const { render_id } = restoreMixRequest.parse(req.body);
      const master = await renders.get(userId, render_id);
      const snapshot =
        master.kind === "master" && master.song_id === song_id ? master.mix_snapshot : null;
      res.json(await mixes.restore(userId, song_id, revision, snapshot));
    })
    .all(methodNotAllowed(["POST"]));

  router
    .route("/renders/:render_id/download")
    .get(async (req, res) => {
      const userId = getRequestUser(req).id;
      const { render_id } = parseParamsOrNotFound(renderParams, req.params);
      const render = await renders.get(userId, render_id);
      if (render.status !== "ready" || render.files.audio === null) {
        throw new ConflictError(
          "render_not_ready",
          "This render isn't ready yet. Wait for it to finish, then download.",
        );
      }
      await core.files.sendFile(req, res, userId, render.files.audio, {
        attachment_name: await renders.downloadName(userId, render),
      });
    })
    .all(methodNotAllowed(["GET", "HEAD"]));

  return router;
};
