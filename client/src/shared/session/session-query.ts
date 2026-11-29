import { queryOptions, useQuery } from "@tanstack/react-query";
import { currentAccount } from "@barz/shared";
import type { z } from "zod";
import { toApiError } from "@/shared/api/api-error";
import { queryKeyRoots } from "@/shared/api/query-keys";
import { request } from "@/shared/api/request";

const UNAUTHENTICATED_STATUS = 401;
const SESSION_STALE_MS = 60_000;
export const SESSION_PROBE_PATH = "/me";

export const sessionUser = currentAccount.omit({ created_at: true });
export type SessionUser = z.infer<typeof sessionUser>;

export async function fetchSession(signal?: AbortSignal): Promise<SessionUser | null> {
  try {
    return await request(sessionUser, {
      method: "GET",
      url: SESSION_PROBE_PATH,
      ...(signal === undefined ? {} : { signal }),
    });
  } catch (error) {
    const apiError = toApiError(error);
    if (apiError.kind === "http" && apiError.status === UNAUTHENTICATED_STATUS) {
      return null;
    }
    throw apiError;
  }
}

export const sessionQuery = queryOptions({
  queryKey: queryKeyRoots.session,
  queryFn: ({ signal }) => fetchSession(signal),
  staleTime: SESSION_STALE_MS,
});

export function useSession(): SessionUser | null {
  const { data } = useQuery(sessionQuery);
  return data ?? null;
}
