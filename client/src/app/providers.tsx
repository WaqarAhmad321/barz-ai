import { QueryClientProvider } from "@tanstack/react-query";
import { useEffect, useState, type ReactNode } from "react";
import { Toaster, toast } from "sonner";
import { handleSessionEnded } from "@/shared/api/http";
import { createQueryClient } from "./query-client";
import { router } from "./router";

const SESSION_ENDED_MESSAGE = "Your session ended. Sign in again.";

export function AppProviders({ children }: { children: ReactNode }) {
  const [queryClient] = useState(createQueryClient);
  useEffect(
    () =>
      handleSessionEnded({
        clearCache: () => {
          queryClient.clear();
        },
        notify: () => {
          toast.error(SESSION_ENDED_MESSAGE);
        },
        navigate: (to) => router.navigate(to),
        currentLocation: () => window.location,
      }),
    [queryClient],
  );
  return (
    <QueryClientProvider client={queryClient}>
      {children}
      <Toaster position="top-right" closeButton richColors />
    </QueryClientProvider>
  );
}
