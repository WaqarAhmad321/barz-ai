import type { ApiError } from "./api-error";

const TOO_MANY_REQUESTS = 429;

export const ERROR_MESSAGES = {
  network: "Can't reach BARZ AI. Check your connection.",
  timeout: "That took too long. Try again.",
  server: "Something went wrong on our side. Try again.",
  rateLimitedSoon: "Slow down a little, try again shortly.",
} as const;

export function messageForError(error: ApiError): string {
  switch (error.kind) {
    case "network":
    case "cancelled":
      return ERROR_MESSAGES.network;
    case "timeout":
      return ERROR_MESSAGES.timeout;
    case "contract":
      return ERROR_MESSAGES.server;
    case "http":
      if (error.status === TOO_MANY_REQUESTS) {
        return error.retryAfterSeconds === null
          ? ERROR_MESSAGES.rateLimitedSoon
          : `Slow down a little, try again in ${error.retryAfterSeconds} seconds.`;
      }
      if (error.isServerError || error.problem === null) {
        return ERROR_MESSAGES.server;
      }
      return error.detail;
  }
}

export function isRetryableError(error: ApiError): boolean {
  return error.kind === "network" || error.kind === "timeout" || error.isServerError;
}
