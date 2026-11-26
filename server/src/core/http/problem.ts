import { STATUS_CODES } from "node:http";
import type { ErrorRequestHandler, Request, RequestHandler } from "express";
import { ZodError } from "zod";
import {
  PROBLEM_CONTENT_TYPE,
  ROOT_FIELD_ERROR_KEY,
  problemType,
  type ProblemCode,
  type ProblemDetails,
} from "@barz/shared";
import { AppError, MethodNotAllowedError, NotFoundError, ValidationError } from "./errors.js";

export interface Problem {
  status: number;
  headers: Readonly<Record<string, string>>;
  body: ProblemDetails;
}

interface ExposedHttpError {
  status: number;
  type?: unknown;
}

function isExposedClientError(error: unknown): error is ExposedHttpError {
  return (
    error instanceof Error &&
    "status" in error &&
    typeof error.status === "number" &&
    error.status >= 400 &&
    error.status < 500 &&
    "expose" in error &&
    error.expose === true
  );
}

const BODY_READ_PROBLEMS: Readonly<Record<string, { code: ProblemCode; detail: string }>> = {
  "entity.parse.failed": {
    code: "invalid_json",
    detail: "The request body is not valid JSON. Send a JSON object.",
  },
  "entity.too.large": {
    code: "payload_too_large",
    detail: "The request body is over 256 KiB. Send less data at once.",
  },
  "charset.unsupported": {
    code: "unsupported_media_type",
    detail: "Send the request body as UTF-8 JSON.",
  },
  "encoding.unsupported": {
    code: "unsupported_media_type",
    detail: "Send the request body without content encoding (no gzip, deflate or br).",
  },
  "request.size.invalid": {
    code: "invalid_json",
    detail: "The request body does not match its Content-Length. Send it again.",
  },
  "request.aborted": {
    code: "invalid_json",
    detail: "The request body was cut off before it ended. Send it again.",
  },
};

const UNREADABLE_REQUEST = new ValidationError(
  { [ROOT_FIELD_ERROR_KEY]: ["The request could not be read. Check the URL and body."] },
  "The request could not be read. Check the URL and body.",
);

const INTERNAL_ERROR = new AppError(
  "internal_error",
  "Something went wrong on our side. Try again in a moment.",
);

function toAppError(error: unknown): AppError {
  if (error instanceof AppError) {
    return error;
  }
  if (error instanceof ZodError) {
    return ValidationError.fromZodError(error);
  }
  if (isExposedClientError(error)) {
    const known = typeof error.type === "string" ? BODY_READ_PROBLEMS[error.type] : undefined;
    if (known !== undefined) {
      return new AppError(known.code, known.detail);
    }
    if (error.status === 400) {
      return UNREADABLE_REQUEST;
    }
  }
  return INTERNAL_ERROR;
}

export function toProblem(error: unknown, requestId: string): Problem {
  const appError = toAppError(error);
  return {
    status: appError.status,
    headers: appError.headers,
    body: {
      ...appError.extensions,
      type: problemType(appError.code),
      title: STATUS_CODES[appError.status] ?? "Error",
      status: appError.status,
      detail: appError.message,
      code: appError.code,
      request_id: requestId,
    },
  };
}

export function requestIdOf(req: Request): string {
  return typeof req.id === "string" ? req.id : "unknown";
}

export const notFoundHandler: RequestHandler = (_req, _res, next) => {
  next(new NotFoundError("No endpoint matches this path. Check the URL."));
};

export function methodNotAllowed(allowedMethods: readonly string[]): RequestHandler {
  return (_req, _res, next) => {
    next(new MethodNotAllowedError(allowedMethods));
  };
}

export const errorHandler: ErrorRequestHandler = (error: unknown, req, res, next) => {
  if (res.headersSent) {
    next(error);
    return;
  }
  const { status, headers, body } = toProblem(error, requestIdOf(req));
  if (status >= 500) {
    req.log.error({ err: error }, "request failed");
  }
  res.status(status).set(headers).type(PROBLEM_CONTENT_TYPE).json(body);
};
