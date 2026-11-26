import type { RequestHandler } from "express";
import { fileParams, fileQuery } from "@barz/shared";
import { parseParamsOrNotFound } from "../http/params.js";
import { getRequestUser } from "../http/session.js";
import type { FilesService } from "./files.service.js";

export function createFilesController(files: FilesService): { stream: RequestHandler } {
  return {
    async stream(req, res) {
      const user = getRequestUser(req);
      const { file_id } = parseParamsOrNotFound(fileParams, req.params);
      const query = fileQuery.parse(req.query);
      await files.sendFile(req, res, user.id, file_id, {
        as_attachment: query.download === "1",
      });
    },
  };
}
