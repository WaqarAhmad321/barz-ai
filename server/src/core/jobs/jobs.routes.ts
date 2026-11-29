import { Router } from "express";
import { methodNotAllowed } from "../http/problem.js";
import { createJobsController } from "./jobs.controller.js";
import type { JobQueue } from "./queue.js";

export function createJobsRouter(jobs: JobQueue): Router {
  const controller = createJobsController(jobs);
  const router = Router();
  router
    .route("/jobs/:job_id")
    .get(controller.show)
    .all(methodNotAllowed(["GET", "HEAD"]));
  return router;
}
