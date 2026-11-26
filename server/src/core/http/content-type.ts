import type { Request, RequestHandler } from "express";
import { UnsupportedMediaTypeError } from "./errors.js";

export const JSON_CONTENT_TYPES = ["application/json", "application/merge-patch+json"] as const;
const MULTIPART = "multipart/form-data";

function acceptedTypes(method: string): string[] {
  return method === "PATCH" ? [...JSON_CONTENT_TYPES, MULTIPART] : ["application/json", MULTIPART];
}

function hasNoBody(req: Request): boolean {
  return req.headers["content-length"] === "0" || req.is(JSON_CONTENT_TYPES[0]) === null;
}

export const requireKnownContentType: RequestHandler = (req, _res, next) => {
  if (hasNoBody(req) || req.is(acceptedTypes(req.method)) !== false) {
    next();
    return;
  }
  next(
    new UnsupportedMediaTypeError(
      req.method === "PATCH"
        ? "Send the body as application/json or application/merge-patch+json."
        : "Send the body as application/json.",
    ),
  );
};
