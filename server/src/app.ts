import cors from "cors";
import express, { Router, type Express } from "express";
import helmet from "helmet";
import type { Connection } from "mongoose";
import { API_BASE_PATH } from "@barz/shared";
import type { AppConfig } from "./config.js";
import { errorHandler, notFoundHandler } from "./core/errors.js";
import { createHealthRouter } from "./core/health/health.routes.js";
import { createHttpLogger, type Logger } from "./core/logger.js";
import { requireAllowedOrigin } from "./core/origin-check.js";

const JSON_BODY_LIMIT = "256kb";
const JSON_CONTENT_TYPES = ["application/json", "application/merge-patch+json"];
const CORS_PREFLIGHT_MAX_AGE_SECONDS = 600;
const CORS_EXPOSED_HEADERS = [
  "Location",
  "X-Request-Id",
  "Retry-After",
  "RateLimit",
  "RateLimit-Policy",
];

export interface AppDeps {
  config: AppConfig;
  logger: Logger;
  db: Connection;
}

function createApiRouter(deps: AppDeps): Router {
  const router = Router();
  router.use(createHealthRouter(deps.db));
  return router;
}

export function createApp(deps: AppDeps): Express {
  const { allowedOrigins, trustProxyHops } = deps.config.http;
  const app = express();
  app.set("trust proxy", trustProxyHops);
  app.use(createHttpLogger(deps.logger));
  app.use(helmet());
  app.use(
    cors({
      origin: [...allowedOrigins],
      credentials: true,
      maxAge: CORS_PREFLIGHT_MAX_AGE_SECONDS,
      exposedHeaders: CORS_EXPOSED_HEADERS,
    }),
  );
  app.use(requireAllowedOrigin(allowedOrigins));
  app.use(express.json({ limit: JSON_BODY_LIMIT, type: JSON_CONTENT_TYPES }));
  app.use(API_BASE_PATH, createApiRouter(deps));
  app.use(notFoundHandler);
  app.use(errorHandler);
  return app;
}
