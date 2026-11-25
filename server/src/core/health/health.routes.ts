import { Router } from "express";
import type { Connection } from "mongoose";
import { methodNotAllowed } from "../errors.js";
import { createHealthController } from "./health.controller.js";

const READ_ONLY_METHODS = ["GET", "HEAD"];

export function createHealthRouter(db: Connection): Router {
  const controller = createHealthController(db);
  const router = Router();
  router.route("/health").get(controller.liveness).all(methodNotAllowed(READ_ONLY_METHODS));
  router.route("/health/ready").get(controller.readiness).all(methodNotAllowed(READ_ONLY_METHODS));
  return router;
}
