import { queryOptions } from "@tanstack/react-query";
import { queryKeyRoots } from "@/shared/api/query-keys";
import { listSessions } from "./auth-api";

export const authKeys = {
  sessions: () => [...queryKeyRoots.session, "devices"] as const,
};

export const sessionsQuery = queryOptions({
  queryKey: authKeys.sessions(),
  queryFn: ({ signal }) => listSessions(signal),
});
