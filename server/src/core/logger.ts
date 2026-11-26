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
const MAX_CAUSE_DEPTH = 4;
const DUPLICATE_KEY_VALUE = /dup key: \{.*?\}/gs;
const QUOTED_VALUE = /\(`[^`]*`\)|"[^"]*"/g;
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

function masked(text: string | undefined): string | undefined {
  return text
    ?.replaceAll(DUPLICATE_KEY_VALUE, "dup key: [redacted]")
    .replaceAll(QUOTED_VALUE, "[redacted]");
}

function keyPatternOf(error: Error): Record<string, number> | undefined {
  if (
    !("keyPattern" in error) ||
    typeof error.keyPattern !== "object" ||
    error.keyPattern === null
  ) {
    return undefined;
  }
  return Object.fromEntries(
    Object.entries(error.keyPattern).filter(
      (entry): entry is [string, number] => typeof entry[1] === "number",
    ),
  );
}

function scalarField(error: Error, name: string): string | number | undefined {
  if (!(name in error)) {
    return undefined;
  }
  const value: unknown = Reflect.get(error, name);
  return typeof value === "string" || typeof value === "number" ? value : undefined;
}

function serializeCause(cause: unknown, depth: number): unknown {
  if (cause === undefined || depth >= MAX_CAUSE_DEPTH) {
    return undefined;
  }
  return serializeAt(cause, depth + 1);
}

// An allowlist: database errors copy document values (emails, password hashes) into keyValue,
// writeErrors[].op, errorResponse, ValidatorError.value and their messages.
function serializeAt(error: unknown, depth: number): unknown {
  if (!(error instanceof Error)) {
    return { type: "NonError", value_type: typeof error };
  }
  return {
    type: error.name,
    message: masked(error.message),
    stack: masked(error.stack),
    code: scalarField(error, "code"),
    codeName: scalarField(error, "codeName"),
    status: scalarField(error, "status"),
    keyPattern: keyPatternOf(error),
    cause: serializeCause(error.cause, depth),
  };
}

export function serializeError(error: unknown): unknown {
  return serializeAt(error, 0);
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
