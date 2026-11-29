import type { RequestHandler } from "express";
import { job as jobContract, jobParams } from "@barz/shared";
import { NotFoundError } from "../http/errors.js";
import { parseParamsOrNotFound } from "../http/params.js";
import { getRequestUser } from "../http/session.js";
import type { JobQueue } from "./queue.js";

export function createJobsController(jobs: JobQueue): { show: RequestHandler } {
  return {
    async show(req, res) {
      const user = getRequestUser(req);
      const { job_id } = parseParamsOrNotFound(jobParams, req.params);
      const job = await jobs.getJobForOwner(user.id, job_id);
      if (job === null) {
        throw new NotFoundError();
      }
      res.set("Cache-Control", "no-store").json(jobContract.parse(job));
    },
  };
}
