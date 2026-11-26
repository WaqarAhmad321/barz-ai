import { randomUUID } from "node:crypto";
import { pino, type DestinationStream, type Logger } from "pino";
import { pinoHttp, type HttpLogger } from "pino-http";
import { API_BASE_PATH } from "@barz/shared";
import type { LogLevel } from "../config.js";

export type { Logger } from "pino";

const SERVICE_NAME = "barz-server";
const REQUEST_ID_HEADER = "x-request-id";
const REQUEST_ID_PATTERN = /^[A-Za-z0-9-]{8,64}$/;
const AUDIO_TOKEN_HEADER = 'headers["x-audio-token"]';
const MAX_SCRUB_DEPTH = 8;
const PERSONAL_ERROR_FIELDS = new Set(["keyValue", "errorResponse"]);
const ERROR_TEXT_FIELDS = new Set(["message", "stack"]);
const DUPLICATE_KEY_VALUE = /dup key: \{.*?\}/gs;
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
  `req.${AUDIO_TOKEN_HEADER}`,
  AUDIO_TOKEN_HEADER,
  `*.${AUDIO_TOKEN_HEADER}`,
  'res.headers["set-cookie"]',
  ...SENSITIVE_KEYS.flatMap((key) => [key, `*.${key}`, `*.*.${key}`]),
];

function withoutPersonalErrorFields(value: unknown, depth: number): unknown {
  if (depth > MAX_SCRUB_DEPTH || typeof value !== "object" || value === null) {
    return value;
  }
  if (Array.isArray(value)) {
    return value.map((item: unknown) => withoutPersonalErrorFields(item, depth + 1));
  }
  const scrubbed: Record<string, unknown> = {};
  for (const [key, field] of Object.entries(value)) {
    if (PERSONAL_ERROR_FIELDS.has(key)) {
      continue;
    }
    scrubbed[key] =
      ERROR_TEXT_FIELDS.has(key) && typeof field === "string"
        ? field.replaceAll(DUPLICATE_KEY_VALUE, "dup key: [redacted]")
        : withoutPersonalErrorFields(field, depth + 1);
  }
  return scrubbed;
}

// MongoDB duplicate-key errors copy the offending values (emails) into keyValue, errorResponse
// and the message, so every serialized error drops or masks them, causes included.
export function serializeError(error: unknown): unknown {
  if (!(error instanceof Error)) {
    return { type: "NonError", value_type: typeof error };
  }
  const serialized: unknown = pino.stdSerializers.err(error);
  return withoutPersonalErrorFields(serialized, 0);
}

export function createLogger(level: LogLevel, destination?: DestinationStream): Logger {
  const options = {
    level,
    base: { service: SERVICE_NAME },
    timestamp: pino.stdTimeFunctions.isoTime,
    formatters: { level: (label: string) => ({ level: label }) },
    redact: { paths: REDACTED_PATHS, censor: "[redacted]" },
    serializers: { err: serializeError },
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
      err: serializeError,
    },
  });
}
