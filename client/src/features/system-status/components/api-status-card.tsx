import { useQuery } from "@tanstack/react-query";
import { ApiError } from "@/shared/api/api-error";
import { apiHealthQueryOptions } from "../api/health";
import { ApiStatusView, type ApiStatusState } from "./api-status-view";

const FALLBACK_DETAIL = "The API did not answer. Check that the server is running.";

export function ApiStatusCard() {
  const health = useQuery(apiHealthQueryOptions());
  const state: ApiStatusState = health.isPending
    ? { kind: "checking" }
    : health.isError
      ? {
          kind: "down",
          detail: health.error instanceof ApiError ? health.error.message : FALLBACK_DETAIL,
          retrying: health.isFetching,
        }
      : { kind: "up" };
  return (
    <ApiStatusView
      state={state}
      onRetry={() => {
        void health.refetch();
      }}
    />
  );
}
