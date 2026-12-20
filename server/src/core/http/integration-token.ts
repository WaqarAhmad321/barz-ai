import { createHash, timingSafeEqual } from "node:crypto";
import express, { Router, type RequestHandler } from "express";
import { AppError, ServiceUnavailableError } from "./errors.js";
import { requireKnownContentType } from "./content-type.js";
import { notFoundHandler } from "./problem.js";

export const INTEGRATION_TOKEN_HEADER = "X-Integration-Token";
const INTEGRATION_BODY_LIMIT = "16kb";

export interface IntegrationSettings {
  available: boolean;
  token: string | null;
}

class InvalidIntegrationTokenError extends AppError {
  constructor() {
    super("invalid_integration_token", "Send the integration token in X-Integration-Token.");
  }
}

const sha256 = (value: string) => createHash("sha256").update(value, "utf8").digest();

// Both sides are hashed first, so the compare is constant-time and the length never leaks.
export function integrationTokenMatches(given: string, expected: string): boolean {
  return timingSafeEqual(sha256(given), sha256(expected));
}

export function requireIntegrationToken(settings: IntegrationSettings): RequestHandler {
  return (req, _res, next) => {
    if (!settings.available || settings.token === null) {
      next(
        new ServiceUnavailableError(
          "integration_unavailable",
          "This integration is turned off on the server.",
        ),
      );
      return;
    }
    const given = req.get(INTEGRATION_TOKEN_HEADER);
    if (given === undefined || !integrationTokenMatches(given, settings.token)) {
      next(new InvalidIntegrationTokenError());
      return;
    }
    next();
  };
}

// Mounted before the Origin check, the session loader and the general limiter: service callers
// send no Origin, and a session cookie must never open these routes.
export function createIntegrationsRouter(settings: IntegrationSettings, routes: Router): Router {
  const router = Router();
  router.use(requireIntegrationToken(settings));
  router.use(requireKnownContentType);
  router.use(express.json({ limit: INTEGRATION_BODY_LIMIT, type: "application/json" }));
  router.use(routes);
  router.use(notFoundHandler);
  return router;
}
