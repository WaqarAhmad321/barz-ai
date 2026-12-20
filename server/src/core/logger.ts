import { randomUUID } from "node:crypto";
import { isIPv4, isIPv6 } from "node:net";
import type { Request, Response } from "express";
import { ipKeyGenerator } from "express-rate-limit";
import { pino, type DestinationStream, type Logger } from "pino";
import { pinoHttp, type HttpLogger } from "pino-http";
import { API_BASE_PATH } from "@barz/shared";
import type { LogLevel } from "../config.js";
import { findRequestUser } from "./http/session.js";

export type { Logger } from "pino";

const SERVICE_NAME = "barz-server";
const REQUEST_ID_HEADER = "x-request-id";
const REQUEST_ID_PATTERN = /^[A-Za-z0-9-]{8,64}$/;
const AUDIO_TOKEN_HEADER = 'headers["x-audio-token"]';
const INTEGRATION_TOKEN_HEADER = 'headers["x-integration-token"]';
const MAX_CAUSE_DEPTH = 4;
const DUPLICATE_KEY_VALUE = /dup key: \{.*?\}/gs;
const QUOTED_VALUE = /\(`[^`]*`\)|"[^"]*"/g;
const LIVENESS_PATH = `${API_BASE_PATH}/health`;
const IPV4_MAPPED_PREFIX = "::ffff:";
const LOGGED_IPV6_PREFIX_BITS = 48;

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
  `req.${INTEGRATION_TOKEN_HEADER}`,
  INTEGRATION_TOKEN_HEADER,
  `*.${INTEGRATION_TOKEN_HEADER}`,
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

function scalarField(error: unknown, name: string): string | number | undefined {
  if (typeof error !== "object" || error === null || !(name in error)) {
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

const NON_ERROR_KEYS_MAX = 10;

// An allowlist: database errors copy document values (emails, password hashes) into keyValue,
// writeErrors[].op, errorResponse, ValidatorError.value and their messages.
function serializeAt(error: unknown, depth: number): unknown {
  if (!(error instanceof Error)) {
    // Its constructor and field names only: a thrown value's fields may hold personal data.
    const maker: unknown =
      typeof error === "object" && error !== null ? Reflect.get(error, "constructor") : undefined;
    return {
      type: "NonError",
      value_type: typeof error,
      constructor_name: typeof maker === "function" ? maker.name : undefined,
      keys:
        typeof error === "object" && error !== null
          ? Object.keys(error).slice(0, NON_ERROR_KEYS_MAX)
          : undefined,
      inner_type: scalarField(error, "type"),
      code: scalarField(error, "code"),
    };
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

// The network, not the address: /24 for IPv4, /48 for IPv6.
export function truncatedIp(ip: string | undefined): string | null {
  if (ip === undefined) {
    return null;
  }
  const unmapped = ip.startsWith(IPV4_MAPPED_PREFIX) ? ip.slice(IPV4_MAPPED_PREFIX.length) : ip;
  if (isIPv4(unmapped)) {
    return `${unmapped.split(".").slice(0, 3).join(".")}.0/24`;
  }
  return isIPv6(ip) ? ipKeyGenerator(ip, LOGGED_IPV6_PREFIX_BITS) : null;
}

// Read when the response finishes, after the session loader has run.
function requestFacts(req: Request): { user_id: string | null; ip: string | null } {
  return { user_id: findRequestUser(req)?.id ?? null, ip: truncatedIp(req.ip) };
}

export function createHttpLogger(logger: Logger): HttpLogger<Request, Response> {
  return pinoHttp<Request, Response>({
    logger,
    customSuccessObject: (req, _res, logged: Record<string, unknown>) => ({
      ...logged,
      ...requestFacts(req),
    }),
    customErrorObject: (req, _res, _error, logged: Record<string, unknown>) => ({
      ...logged,
      ...requestFacts(req),
    }),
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
