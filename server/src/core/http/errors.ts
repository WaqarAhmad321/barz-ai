import type { ZodError, core } from "zod";
import {
  PROBLEM_STATUS,
  ROOT_FIELD_ERROR_KEY,
  type ProblemCode,
  type ProblemCodeWithStatus,
} from "@barz/shared";

export type ProblemExtensions = Readonly<Record<string, unknown>>;

export interface AppErrorOptions {
  headers?: Readonly<Record<string, string>>;
  extensions?: ProblemExtensions;
  cause?: unknown;
}

export class AppError extends Error {
  readonly code: ProblemCode;
  readonly status: number;
  readonly headers: Readonly<Record<string, string>>;
  readonly extensions: ProblemExtensions;

  constructor(code: ProblemCode, detail: string, options: AppErrorOptions = {}) {
    super(detail, { cause: options.cause });
    this.name = new.target.name;
    this.code = code;
    this.status = PROBLEM_STATUS[code];
    this.headers = options.headers ?? {};
    this.extensions = options.extensions ?? {};
  }
}

export type FieldErrors = Readonly<Record<string, readonly string[]>>;

export function fieldErrorsFromIssues(issues: readonly core.$ZodIssue[]): Record<string, string[]> {
  const fieldErrors: Record<string, string[]> = {};
  for (const issue of issues) {
    const field = issue.path.length === 0 ? ROOT_FIELD_ERROR_KEY : issue.path.map(String).join(".");
    (fieldErrors[field] ??= []).push(issue.message);
  }
  return fieldErrors;
}

export class ValidationError extends AppError {
  readonly fieldErrors: FieldErrors;

  constructor(
    fieldErrors: FieldErrors,
    detail = "Some fields need fixing. Check them and try again.",
  ) {
    super("validation_failed", detail, { extensions: { errors: fieldErrors } });
    this.fieldErrors = fieldErrors;
  }

  static fromZodError(error: ZodError): ValidationError {
    return new ValidationError(fieldErrorsFromIssues(error.issues));
  }
}

export class UnauthenticatedError extends AppError {
  constructor(detail = "Sign in to continue.") {
    super("unauthenticated", detail);
  }
}

export class ForbiddenError extends AppError {
  constructor(code: ProblemCodeWithStatus<403>, detail: string, options: AppErrorOptions = {}) {
    super(code, detail, options);
  }
}

export class NotFoundError extends AppError {
  constructor(
    detail = "That isn't in your studio. It may have been deleted.",
    code: ProblemCodeWithStatus<404> = "not_found",
  ) {
    super(code, detail);
  }
}

export class MethodNotAllowedError extends AppError {
  constructor(allowedMethods: readonly string[]) {
    super("method_not_allowed", `This path accepts ${allowedMethods.join(" and ")} only.`, {
      headers: { Allow: allowedMethods.join(", ") },
    });
  }
}

export class ConflictError extends AppError {
  constructor(code: ProblemCodeWithStatus<409>, detail: string, options: AppErrorOptions = {}) {
    super(code, detail, options);
  }
}

export class PayloadTooLargeError extends AppError {
  constructor(code: ProblemCodeWithStatus<413>, detail: string, options: AppErrorOptions = {}) {
    super(code, detail, options);
  }
}

export class UnsupportedMediaTypeError extends AppError {
  constructor(
    detail: string,
    code: ProblemCodeWithStatus<415> = "unsupported_media_type",
    options: AppErrorOptions = {},
  ) {
    super(code, detail, options);
  }
}

export class RateLimitedError extends AppError {
  constructor(
    retryAfterSeconds: number,
    detail = "Too many tries. Wait a moment and try again.",
    code: ProblemCodeWithStatus<429> = "rate_limited",
  ) {
    super(code, detail, {
      headers: { "Retry-After": String(Math.max(1, Math.ceil(retryAfterSeconds))) },
    });
  }
}

export class ServiceUnavailableError extends AppError {
  constructor(code: ProblemCodeWithStatus<503>, detail: string, options: AppErrorOptions = {}) {
    super(code, detail, options);
  }
}
