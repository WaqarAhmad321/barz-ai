import { isAxiosError } from "axios";
import { problemDetails } from "@barz/shared";

const NETWORK_ERROR_STATUS = 0;

export class ApiError extends Error {
  readonly status: number;
  readonly title: string;
  readonly code: string | undefined;
  readonly fieldErrors: Readonly<Record<string, string[]>>;

  constructor(options: {
    status: number;
    title: string;
    detail: string;
    code?: string | undefined;
    fieldErrors?: Record<string, string[]> | undefined;
    cause?: unknown;
  }) {
    super(options.detail, { cause: options.cause });
    this.name = "ApiError";
    this.status = options.status;
    this.title = options.title;
    this.code = options.code;
    this.fieldErrors = options.fieldErrors ?? {};
  }

  get isNetworkError(): boolean {
    return this.status === NETWORK_ERROR_STATUS;
  }

  get isClientError(): boolean {
    return this.status >= 400 && this.status < 500;
  }
}

export function toApiError(error: unknown): ApiError {
  if (error instanceof ApiError) {
    return error;
  }
  if (!isAxiosError(error)) {
    return new ApiError({
      status: NETWORK_ERROR_STATUS,
      title: "Request failed",
      detail: "The request could not be sent. Try again.",
      code: "request_failed",
      cause: error,
    });
  }
  if (error.response === undefined) {
    return new ApiError({
      status: NETWORK_ERROR_STATUS,
      title: "Network error",
      detail: "BARZ AI can't be reached. Check your connection and try again.",
      code: "network_error",
      cause: error,
    });
  }
  const problem = problemDetails.safeParse(error.response.data);
  if (!problem.success) {
    return new ApiError({
      status: error.response.status,
      title: "Unexpected response",
      detail: "The server sent a response the app doesn't understand. Try again shortly.",
      code: "unexpected_response",
      cause: error,
    });
  }
  return new ApiError({
    status: problem.data.status,
    title: problem.data.title,
    detail: problem.data.detail ?? problem.data.title,
    code: problem.data.code,
    fieldErrors: problem.data.errors,
    cause: error,
  });
}
