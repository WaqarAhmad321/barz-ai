import { randomUUID } from "node:crypto";
import { pino, type DestinationStream, type Logger } from "pino";
import { pinoHttp, type HttpLogger } from "pino-http";
import { API_BASE_PATH } from "@barz/shared";
import type { LogLevel } from "../config.js";

export type { Logger } from "pino";

const SERVICE_NAME = "barz-server";
const REQUEST_ID_HEADER = "x-request-id";
const REQUEST_ID_PATTERN = /^[A-Za-z0-9._-]{1,128}$/;
const LIVENESS_PATH = `${API_BASE_PATH}/health`;

const SENSITIVE_KEYS = [
  "password",
  "current_password",
  "new_password",
  "password_hash",
  "token",
  "access_token",
  "refresh_token",
  "session_token",
  "api_key",
  "secret",
  "authorization",
  "cookie",
];

export const REDACTED_PATHS = [
  "req.headers.authorization",
  "req.headers.cookie",
  'req.headers["x-service-token"]',
  'res.headers["set-cookie"]',
  ...SENSITIVE_KEYS.flatMap((key) => [key, `*.${key}`, `*.*.${key}`]),
];

export function createLogger(level: LogLevel, destination?: DestinationStream): Logger {
  const options = {
    level,
    base: { service: SERVICE_NAME },
    timestamp: pino.stdTimeFunctions.isoTime,
    formatters: { level: (label: string) => ({ level: label }) },
    redact: { paths: REDACTED_PATHS, censor: "[redacted]" },
  };
  return destination === undefined ? pino(options) : pino(options, destination);
}

interface SerializedRequest {
  id: unknown;
  method: string;
  url: string;
}

interface SerializedResponse {
  statusCode: number;
}

function pathWithoutQuery(url: string): string {
  const queryStart = url.indexOf("?");
  return queryStart === -1 ? url : url.slice(0, queryStart);
}

export function createHttpLogger(logger: Logger): HttpLogger {
  return pinoHttp({
    logger,
    genReqId(req, res) {
      const incoming = req.headers[REQUEST_ID_HEADER];
      const id =
        typeof incoming === "string" && REQUEST_ID_PATTERN.test(incoming) ? incoming : randomUUID();
      res.setHeader("X-Request-Id", id);
      return id;
    },
    customLogLevel(_req, res, error) {
      if (error !== undefined || res.statusCode >= 500) {
        return "error";
      }
      return res.statusCode >= 400 ? "warn" : "info";
    },
    autoLogging: {
      ignore: (req) => req.method === "GET" && req.url === LIVENESS_PATH,
    },
    serializers: {
      req: (req: SerializedRequest) => ({
        id: req.id,
        method: req.method,
        path: pathWithoutQuery(req.url),
      }),
      res: (res: SerializedResponse) => ({ status_code: res.statusCode }),
    },
  });
}
