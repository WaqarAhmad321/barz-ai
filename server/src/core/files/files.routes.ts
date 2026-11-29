import { Router } from "express";
import { methodNotAllowed } from "../http/problem.js";
import { createFilesController } from "./files.controller.js";
import type { FilesService } from "./files.service.js";

export function createFilesRouter(files: FilesService): Router {
  const controller = createFilesController(files);
  const router = Router();
  router
    .route("/files/:file_id")
    .get(controller.stream)
    .all(methodNotAllowed(["GET", "HEAD"]));
  return router;
}
