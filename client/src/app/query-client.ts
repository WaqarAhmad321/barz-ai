import { MutationCache, QueryCache, QueryClient } from "@tanstack/react-query";
import { toast } from "sonner";
import { ApiError } from "@/shared/api/api-error";

const STALE_TIME_MS = 30_000;
const MAX_QUERY_RETRIES = 2;
const FALLBACK_ERROR_MESSAGE = "Something went wrong. Try again.";

function errorMessage(error: unknown): string {
  return error instanceof ApiError ? error.message : FALLBACK_ERROR_MESSAGE;
}

function shouldRetry(failureCount: number, error: unknown): boolean {
  if (error instanceof ApiError && error.isClientError) {
    return false;
  }
  return failureCount < MAX_QUERY_RETRIES;
}

export function createQueryClient(): QueryClient {
  return new QueryClient({
    queryCache: new QueryCache({
      onError(error, query) {
        // A first load shows its error inline; only a failed background refresh needs a toast.
        if (query.state.data !== undefined) {
          toast.error(errorMessage(error));
        }
      },
    }),
    mutationCache: new MutationCache({
      onError(error, _variables, _onMutateResult, mutation) {
        if (mutation.options.onError === undefined) {
          toast.error(errorMessage(error));
        }
      },
    }),
    defaultOptions: {
      queries: { staleTime: STALE_TIME_MS, retry: shouldRetry },
      mutations: { retry: false },
    },
  });
}
