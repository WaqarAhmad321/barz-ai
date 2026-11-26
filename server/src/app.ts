import cors from "cors";
import express, { Router, type Express } from "express";
import helmet from "helmet";
import type { Connection } from "mongoose";
import { API_BASE_PATH } from "@barz/shared";
import type { AppConfig } from "./config.js";
import type { Clock } from "./core/clock.js";
import type { LyricEngine } from "./core/engine.js";
import { createHealthRouter } from "./core/health/health.routes.js";
import { JSON_CONTENT_TYPES, requireKnownContentType } from "./core/http/content-type.js";
import { requireAppOrigin } from "./core/http/origin-check.js";
import { errorHandler, notFoundHandler } from "./core/http/problem.js";
import type { AiClient } from "./core/integrations/ai.js";
import type { AudioClient } from "./core/integrations/audio-service.js";
import type { Mailer } from "./core/integrations/mailer.js";
import { createHttpLogger, type Logger } from "./core/logger.js";
import type { Storage } from "./core/storage.js";
import { createModuleRouters } from "./modules/index.js";

const JSON_BODY_LIMIT = "256kb";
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
  storage: Storage;
  mailer: Mailer;
  ai: AiClient;
  audio: AudioClient;
  clock: Clock;
  engine: LyricEngine;
}

export interface App {
  http: Express;
  beginShutdown(): void;
}

export function createApp(deps: AppDeps): App {
  const { appOrigin, trustProxyHops } = deps.config.http;
  const lifecycle = { shuttingDown: false };
  const isShuttingDown = () => lifecycle.shuttingDown;

  const api = Router();
  api.use(createHealthRouter({ ...deps, isShuttingDown }));
  const modules = createModuleRouters(deps);
  api.use(modules.auth);
  api.use(modules.studio);

  const app = express();
  app.disable("x-powered-by");
  app.set("trust proxy", trustProxyHops);
  app.use(createHttpLogger(deps.logger));
  app.use(helmet({ referrerPolicy: { policy: "no-referrer" } }));
  app.use(
    cors({
      origin: [appOrigin],
      credentials: true,
      maxAge: CORS_PREFLIGHT_MAX_AGE_SECONDS,
      exposedHeaders: CORS_EXPOSED_HEADERS,
    }),
  );
  app.use(requireAppOrigin(appOrigin));
  app.use(requireKnownContentType);
  app.use(express.json({ limit: JSON_BODY_LIMIT, type: [...JSON_CONTENT_TYPES], inflate: false }));
  app.use(API_BASE_PATH, api);
  app.use(notFoundHandler);
  app.use(errorHandler);

  return {
    http: app,
    beginShutdown() {
      lifecycle.shuttingDown = true;
    },
  };
}
