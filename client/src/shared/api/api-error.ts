import { isAxiosError, isCancel, type AxiosError } from "axios";
import { problemDetails, type ProblemDetails } from "@barz/shared";

const NETWORK_ERROR_STATUS = 0;
const TIMEOUT_CODES = new Set(["ECONNABORTED", "ETIMEDOUT"]);
const SECONDS_PATTERN = /^\d+$/;
const MS_PER_SECOND = 1000;

export type ApiErrorKind = "http" | "network" | "timeout" | "contract" | "cancelled";

export interface ApiErrorOptions {
  kind: ApiErrorKind;
  status: number;
  title: string;
  detail: string;
  code?: string | undefined;
  fieldErrors?: Record<string, string[]> | undefined;
  retryAfterSeconds?: number | null | undefined;
  problem?: ProblemDetails | null | undefined;
  cause?: unknown;
}

export class ApiError extends Error {
  readonly kind: ApiErrorKind;
  readonly status: number;
  readonly title: string;
  readonly detail: string;
  readonly code: string | undefined;
  readonly fieldErrors: Readonly<Record<string, string[]>>;
  readonly retryAfterSeconds: number | null;
  readonly problem: ProblemDetails | null;

  constructor(options: ApiErrorOptions) {
    super(options.detail, { cause: options.cause });
    this.name = "ApiError";
    this.kind = options.kind;
    this.status = options.status;
    this.title = options.title;
    this.detail = options.detail;
    this.code = options.code;
    this.fieldErrors = options.fieldErrors ?? {};
    this.retryAfterSeconds = options.retryAfterSeconds ?? null;
    this.problem = options.problem ?? null;
  }

  get isNetworkError(): boolean {
    return this.kind === "network" || this.kind === "timeout";
  }

  get isClientError(): boolean {
    return this.status >= 400 && this.status < 500;
  }

  get isServerError(): boolean {
    return this.status >= 500;
  }
}

export function retryAfterSecondsFrom(header: unknown, now: number): number | null {
  if (typeof header !== "string" || header.trim() === "") {
    return null;
  }
  const value = header.trim();
  if (SECONDS_PATTERN.test(value)) {
    return Number(value);
  }
  const date = Date.parse(value);
  return Number.isNaN(date) ? null : Math.max(0, Math.ceil((date - now) / MS_PER_SECOND));
}

function transportError(error: AxiosError): ApiError {
  if (TIMEOUT_CODES.has(error.code ?? "")) {
    return new ApiError({
      kind: "timeout",
      status: NETWORK_ERROR_STATUS,
      title: "Timed out",
      detail: "That took too long. Try again.",
      code: "timeout",
      cause: error,
    });
  }
  return new ApiError({
    kind: "network",
    status: NETWORK_ERROR_STATUS,
    title: "Network error",
    detail: "Can't reach BARZ AI. Check your connection.",
    code: "network_error",
    cause: error,
  });
}

export function contractError(cause: unknown, status: number): ApiError {
  return new ApiError({
    kind: "contract",
    status,
    title: "Unexpected response",
    detail: "Something went wrong on our side. Try again.",
    code: "contract_mismatch",
    cause,
  });
}

export function toApiError(error: unknown): ApiError {
  if (error instanceof ApiError) {
    return error;
  }
  if (isCancel(error)) {
    return new ApiError({
      kind: "cancelled",
      status: NETWORK_ERROR_STATUS,
      title: "Cancelled",
      detail: "The request was cancelled.",
      code: "cancelled",
      cause: error,
    });
  }
  if (!isAxiosError(error)) {
    return new ApiError({
      kind: "network",
      status: NETWORK_ERROR_STATUS,
      title: "Request failed",
      detail: "The request could not be sent. Try again.",
      code: "request_failed",
      cause: error,
    });
  }
  if (error.response === undefined) {
    return transportError(error);
  }
  const retryAfterHeader: unknown = error.response.headers["retry-after"];
  return apiErrorFromResponse(error.response.status, error.response.data, retryAfterHeader, error);
}

// A problem+json response read by any transport (axios, or fetch for event streams).
export function apiErrorFromResponse(
  status: number,
  body: unknown,
  retryAfterHeader: unknown,
  cause: unknown,
): ApiError {
  const retryAfterSeconds = retryAfterSecondsFrom(retryAfterHeader, Date.now());
  const problem = problemDetails.safeParse(body);
  if (!problem.success) {
    return new ApiError({
      kind: "http",
      status,
      title: "Unexpected response",
      detail: "Something went wrong on our side. Try again.",
      code: "unexpected_response",
      retryAfterSeconds,
      cause,
    });
  }
  return new ApiError({
    kind: "http",
    status: problem.data.status,
    title: problem.data.title,
    detail: problem.data.detail,
    code: problem.data.code,
    fieldErrors: problem.data.errors,
    retryAfterSeconds,
    problem: problem.data,
    cause,
  });
}
