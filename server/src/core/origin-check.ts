import type { RequestHandler } from "express";
import { ForbiddenError } from "./errors.js";

const SAFE_METHODS = new Set(["GET", "HEAD", "OPTIONS"]);

export function requireAllowedOrigin(allowedOrigins: readonly string[]): RequestHandler {
  const allowed = new Set(allowedOrigins);
  return (req, _res, next) => {
    const origin = req.get("origin");
    if (SAFE_METHODS.has(req.method) || (origin !== undefined && allowed.has(origin))) {
      next();
      return;
    }
    next(
      new ForbiddenError("This request must come from the BARZ AI app.", {
        code: "origin_not_allowed",
      }),
    );
  };
}
