import type { RequestHandler } from "express";
import { ForbiddenError } from "./errors.js";

const SAFE_METHODS = new Set(["GET", "HEAD", "OPTIONS"]);

export function requireAppOrigin(appOrigin: string): RequestHandler {
  return (req, _res, next) => {
    if (SAFE_METHODS.has(req.method) || req.get("origin") === appOrigin) {
      next();
      return;
    }
    next(
      new ForbiddenError(
        "origin_rejected",
        "This request must come from the BARZ AI studio. Reload the studio and try again.",
      ),
    );
  };
}
