import { Router } from "express";
import { beatParams, takeAnalysisRequest, takeParams } from "@barz/shared";
import { parseParamsOrNotFound } from "../../core/http/params.js";
import { methodNotAllowed } from "../../core/http/problem.js";
import { getRequestUser } from "../../core/http/session.js";
import { registerUserDataDeleter } from "../auth/user-data.js";
import type { ModuleRouterFactory } from "../index.js";
import { analysisModule } from "./index.js";

const HOUR_MS = 60 * 60 * 1000;
const RERUN_POLICY = { name: "analysis_rerun", limit: 30, window_ms: HOUR_MS };

export const createAnalysisRouter: ModuleRouterFactory = (core) => {
  const analysis = analysisModule(core);
  analysis.registerJobs();
  registerUserDataDeleter(core, "analysis", (userId) => analysis.deleteAllForUser(userId));
  const rerunLimit = core.rateLimit(RERUN_POLICY, { key: (req) => getRequestUser(req).id });

  const router = Router();
  router
    .route("/beats/:beat_id/analysis")
    .get(async (req, res) => {
      const { beat_id } = parseParamsOrNotFound(beatParams, req.params);
      res.json(await analysis.beatState(getRequestUser(req).id, beat_id));
    })
    .post(rerunLimit, async (req, res) => {
      const userId = getRequestUser(req).id;
      const { beat_id } = parseParamsOrNotFound(beatParams, req.params);
      res.status(202).json({ job: await analysis.rerunBeat(userId, beat_id) });
    })
    .all(methodNotAllowed(["GET", "HEAD", "POST"]));
  router
    .route("/takes/:take_id/analysis")
    .get(async (req, res) => {
      const { take_id } = parseParamsOrNotFound(takeParams, req.params);
      res.json(await analysis.takes.state(getRequestUser(req).id, take_id));
    })
    .post(rerunLimit, async (req, res) => {
      const { take_id } = parseParamsOrNotFound(takeParams, req.params);
      const { stages } = takeAnalysisRequest.parse(req.body ?? {});
      res
        .status(202)
        .json({ job: await analysis.takes.rerun(getRequestUser(req).id, take_id, stages) });
    })
    .all(methodNotAllowed(["GET", "HEAD", "POST"]));
  return router;
};
