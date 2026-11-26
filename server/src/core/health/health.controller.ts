import type { RequestHandler } from "express";
import { checkLiveness, checkReadiness, type HealthDeps } from "./health.service.js";

export function createHealthController(deps: HealthDeps): {
  liveness: RequestHandler;
  readiness: RequestHandler;
} {
  return {
    liveness(_req, res) {
      res.json(checkLiveness(deps));
    },
    async readiness(_req, res) {
      res.json(await checkReadiness(deps));
    },
  };
}
