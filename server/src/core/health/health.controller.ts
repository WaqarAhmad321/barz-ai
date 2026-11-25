import type { RequestHandler } from "express";
import type { Connection } from "mongoose";
import { checkLiveness, checkReadiness } from "./health.service.js";

export function createHealthController(db: Connection): {
  liveness: RequestHandler;
  readiness: RequestHandler;
} {
  return {
    liveness(_req, res) {
      res.json(checkLiveness());
    },
    async readiness(_req, res) {
      res.json(await checkReadiness(db));
    },
  };
}
