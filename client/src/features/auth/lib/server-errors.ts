import type { FieldValues, Path, UseFormSetError } from "react-hook-form";
import type { ApiError } from "@/shared/api/api-error";
import { messageForError } from "@/shared/api/error-message";

const TOO_MANY_REQUESTS = 429;
const SECONDS_PER_MINUTE = 60;
const FALLBACK_WAIT = "a minute";

export function waitPhrase(seconds: number | null): string {
  if (seconds === null || seconds <= 0) {
    return FALLBACK_WAIT;
  }
  if (seconds < SECONDS_PER_MINUTE) {
    return seconds === 1 ? "1 second" : `${seconds} seconds`;
  }
  const minutes = Math.ceil(seconds / SECONDS_PER_MINUTE);
  return minutes === 1 ? "1 minute" : `${minutes} minutes`;
}

export function authErrorMessage(error: ApiError): string {
  if (error.kind === "http" && error.status === TOO_MANY_REQUESTS) {
    return `Too many tries. Wait ${waitPhrase(error.retryAfterSeconds)} and try again.`;
  }
  return messageForError(error);
}

export function applyFieldErrors<Values extends FieldValues>(
  error: ApiError,
  setError: UseFormSetError<Values>,
  fields: readonly Path<Values>[],
): boolean {
  let applied = false;
  for (const field of fields) {
    const message = error.fieldErrors[field]?.[0];
    if (message !== undefined) {
      setError(field, { type: "server", message }, { shouldFocus: !applied });
      applied = true;
    }
  }
  return applied;
}
