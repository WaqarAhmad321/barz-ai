import { STATUS_CODES } from "node:http";
import type { ErrorRequestHandler, RequestHandler } from "express";
import { ZodError, type core } from "zod";
import { PROBLEM_CONTENT_TYPE, type ProblemDetails } from "@barz/shared";

interface ProblemOptions {
  code?: string;
  cause?: unknown;
}

export class AppError extends Error {
  readonly status: number;
  readonly code: string | undefined;
  readonly headers: Readonly<Record<string, string>>;

  constructor(
    status: number,
    detail: string,
    options: ProblemOptions & { headers?: Record<string, string> } = {},
  ) {
    super(detail, { cause: options.cause });
    this.name = new.target.name;
    this.status = status;
    this.code = options.code;
    this.headers = options.headers ?? {};
  }
}

export class ValidationError extends AppError {
  readonly fieldErrors: Readonly<Record<string, string[]>>;

  constructor(
    fieldErrors: Record<string, string[]>,
    detail = "The request has invalid fields. Fix them and try again.",
  ) {
    super(400, detail, { code: "validation_failed" });
    this.fieldErrors = fieldErrors;
  }

  static fromZodError(error: ZodError): ValidationError {
    return new ValidationError(fieldErrorsFromIssues(error.issues));
  }
}

export class UnauthorizedError extends AppError {
  constructor(detail = "Sign in to continue.", options: ProblemOptions = {}) {
    super(401, detail, { code: "unauthenticated", ...options });
  }
}

export class ForbiddenError extends AppError {
  constructor(detail: string, options: ProblemOptions = {}) {
    super(403, detail, options);
  }
}

export class NotFoundError extends AppError {
  constructor(detail = "The requested resource was not found.", options: ProblemOptions = {}) {
    super(404, detail, options);
  }
}

export class MethodNotAllowedError extends AppError {
  constructor(allowedMethods: readonly string[]) {
    super(405, `This endpoint accepts ${allowedMethods.join(", ")} only.`, {
      code: "method_not_allowed",
      headers: { Allow: allowedMethods.join(", ") },
    });
  }
}

export class ConflictError extends AppError {
  constructor(detail: string, options: ProblemOptions = {}) {
    super(409, detail, options);
  }
}

export class PayloadTooLargeError extends AppError {
  constructor(detail: string, options: ProblemOptions = {}) {
    super(413, detail, { code: "payload_too_large", ...options });
  }
}

export class RateLimitedError extends AppError {
  constructor(
    retryAfterSeconds: number,
    detail = "Too many requests. Wait a moment and try again.",
  ) {
    super(429, detail, {
      code: "rate_limited",
      headers: { "Retry-After": String(Math.max(1, Math.ceil(retryAfterSeconds))) },
    });
  }
}

export class ServiceUnavailableError extends AppError {
  constructor(detail: string, options: ProblemOptions = {}) {
    super(503, detail, { code: "service_unavailable", ...options });
  }
}

const ROOT_FIELD = "root";

export function fieldErrorsFromIssues(issues: readonly core.$ZodIssue[]): Record<string, string[]> {
  const fieldErrors: Record<string, string[]> = {};
  for (const issue of issues) {
    const field = issue.path.length === 0 ? ROOT_FIELD : issue.path.map(String).join(".");
    (fieldErrors[field] ??= []).push(issue.message);
  }
  return fieldErrors;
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

const BODY_PARSER_PROBLEMS: Readonly<Record<string, Pick<ProblemDetails, "detail" | "code">>> = {
  "entity.parse.failed": { detail: "The request body is not valid JSON.", code: "invalid_json" },
  "entity.too.large": { detail: "The request body is too large.", code: "payload_too_large" },
  "charset.unsupported": { detail: "Send the request body as UTF-8 JSON." },
  "encoding.unsupported": { detail: "Send the request body without content encoding." },
};

interface Problem {
  status: number;
  headers: Readonly<Record<string, string>>;
  body: ProblemDetails;
}

function problem(
  status: number,
  detail: string,
  extra: Partial<ProblemDetails> = {},
): ProblemDetails {
  return {
    type: "about:blank",
    title: STATUS_CODES[status] ?? "Error",
    status,
    detail,
    ...extra,
  };
}

export function toProblem(error: unknown): Problem {
  if (error instanceof ZodError) {
    return toProblem(ValidationError.fromZodError(error));
  }
  if (error instanceof AppError) {
    const code = error.code === undefined ? {} : { code: error.code };
    const extensions =
      error instanceof ValidationError ? { ...code, errors: { ...error.fieldErrors } } : code;
    return {
      status: error.status,
      headers: error.headers,
      body: problem(error.status, error.message, extensions),
    };
  }
  if (isExposedClientError(error)) {
    const known = typeof error.type === "string" ? BODY_PARSER_PROBLEMS[error.type] : undefined;
    return {
      status: error.status,
      headers: {},
      body: { ...problem(error.status, "The request could not be processed."), ...known },
    };
  }
  return {
    status: 500,
    headers: {},
    body: problem(500, "Something went wrong on our side. Try again in a moment."),
  };
}

export const notFoundHandler: RequestHandler = (_req, _res, next) => {
  next(new NotFoundError("No endpoint matches this method and path."));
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
  const { status, headers, body } = toProblem(error);
  if (status >= 500) {
    req.log.error({ err: error }, "request failed");
  }
  res.status(status).set(headers).type(PROBLEM_CONTENT_TYPE).json(body);
};
