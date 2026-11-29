import { MutationCache, QueryCache, QueryClient } from "@tanstack/react-query";
import { toApiError } from "@/shared/api/api-error";
import { isRetryableError, messageForError } from "@/shared/api/error-message";
import "@/shared/api/query-meta";
import { notifyError } from "@/shared/ui/notify";

const STALE_TIME_MS = 30_000;
const GC_TIME_MS = 5 * 60_000;
const MAX_QUERY_RETRIES = 2;

export function shouldRetryQuery(failureCount: number, error: unknown): boolean {
  return failureCount < MAX_QUERY_RETRIES && isRetryableError(toApiError(error));
}

export function createQueryClient(): QueryClient {
  return new QueryClient({
    queryCache: new QueryCache({
      onError(error, query) {
        const apiError = toApiError(error);
        if (query.state.data === undefined || apiError.kind === "cancelled") {
          return;
        }
        notifyError(query.meta?.refreshFailedMessage ?? messageForError(apiError));
      },
    }),
    mutationCache: new MutationCache({
      onError(error, _variables, _onMutateResult, mutation) {
        const apiError = toApiError(error);
        if (mutation.meta?.errorsShownInline === true || apiError.kind === "cancelled") {
          return;
        }
        notifyError(apiError);
      },
    }),
    defaultOptions: {
      queries: {
        staleTime: STALE_TIME_MS,
        gcTime: GC_TIME_MS,
        refetchOnWindowFocus: true,
        retry: shouldRetryQuery,
        throwOnError: false,
      },
      mutations: { retry: 0 },
    },
  });
}

export const queryClient = createQueryClient();
