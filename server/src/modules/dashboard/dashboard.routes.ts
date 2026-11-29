import { Router } from "express";
import { methodNotAllowed } from "../../core/http/problem.js";
import { getRequestUser } from "../../core/http/session.js";
import type { ModuleRouterFactory } from "../index.js";
import { createDashboardService } from "./dashboard.service.js";

export const createDashboardRouter: ModuleRouterFactory = (core) => {
  const dashboard = createDashboardService(core);
  const router = Router();
  router
    .route("/dashboard")
    .get(async (req, res) => {
      res.json(await dashboard.summary(getRequestUser(req).id));
    })
    .all(methodNotAllowed(["GET", "HEAD"]));
  return router;
};
