import axios, { isAxiosError } from "axios";
import { clientConfig } from "@/shared/config";
import { ApiError, toApiError } from "./api-error";

const REQUEST_TIMEOUT_MS = 20_000;
const UNAUTHENTICATED_STATUS = 401;
const SIGN_IN_PATH = "/sign-in";
const SESSION_PROBE_PATH = "/me";
const AUTH_PATH_PREFIX = "/auth/";

export const http = axios.create({
  baseURL: clientConfig.apiBaseUrl,
  withCredentials: true,
  timeout: REQUEST_TIMEOUT_MS,
  headers: { Accept: "application/json" },
});

http.interceptors.response.use(undefined, (error: unknown) => Promise.reject(toApiError(error)));

export function signInPathFor(location: Pick<Location, "pathname" | "search">): string {
  const next = `${location.pathname}${location.search}`;
  return `${SIGN_IN_PATH}?next=${encodeURIComponent(next)}`;
}

// A 401 from sign-in itself or from the session probe is an answer, not an ended session.
function endsSession(error: ApiError): boolean {
  if (error.status !== UNAUTHENTICATED_STATUS || !isAxiosError(error.cause)) {
    return false;
  }
  const path = error.cause.config?.url ?? "";
  return path !== SESSION_PROBE_PATH && !path.startsWith(AUTH_PATH_PREFIX);
}

export interface SessionEndedHandlers {
  clearCache(): void;
  notify(): void;
  navigate(to: string): Promise<void> | void;
  currentLocation(): Pick<Location, "pathname" | "search">;
}

export function handleSessionEnded(handlers: SessionEndedHandlers): () => void {
  let redirecting = false;
  const interceptor = http.interceptors.response.use(undefined, async (error: unknown) => {
    const apiError = toApiError(error);
    const location = handlers.currentLocation();
    if (!redirecting && endsSession(apiError) && location.pathname !== SIGN_IN_PATH) {
      redirecting = true;
      handlers.clearCache();
      handlers.notify();
      try {
        await handlers.navigate(signInPathFor(location));
      } finally {
        redirecting = false;
      }
    }
    return Promise.reject(apiError);
  });
  return () => {
    http.interceptors.response.eject(interceptor);
  };
}
