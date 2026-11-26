import { Router } from "express";
import { methodNotAllowed } from "../http/problem.js";
import { createHealthController } from "./health.controller.js";
import type { HealthDeps } from "./health.service.js";

const READ_ONLY_METHODS = ["GET", "HEAD"];

export function createHealthRouter(deps: HealthDeps): Router {
  const controller = createHealthController(deps);
  const router = Router();
  router.route("/health").get(controller.liveness).all(methodNotAllowed(READ_ONLY_METHODS));
  router.route("/health/ready").get(controller.readiness).all(methodNotAllowed(READ_ONLY_METHODS));
  return router;
}
