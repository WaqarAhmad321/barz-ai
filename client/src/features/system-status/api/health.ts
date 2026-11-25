import { queryOptions } from "@tanstack/react-query";
import { healthStatus, type HealthStatus } from "@barz/shared";
import { http } from "@/shared/api/http";

export const systemStatusKeys = {
  all: ["system-status"] as const,
  health: () => [...systemStatusKeys.all, "health"] as const,
};

async function fetchApiHealth(signal: AbortSignal): Promise<HealthStatus> {
  const response = await http.get<unknown>("/health", { signal });
  return healthStatus.parse(response.data);
}

export function apiHealthQueryOptions() {
  return queryOptions({
    queryKey: systemStatusKeys.health(),
    queryFn: ({ signal }) => fetchApiHealth(signal),
  });
}
