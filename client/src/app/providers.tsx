import { QueryClientProvider } from "@tanstack/react-query";
import { useEffect, type ReactNode } from "react";
import { handleSessionEnded } from "@/shared/api/http";
import { AnnouncerProvider } from "@/shared/a11y/announcer";
import { PHONE_QUERY, useMediaQuery } from "@/shared/lib/use-media-query";
import { ShortcutsProvider } from "@/shared/shortcuts/shortcuts-provider";
import { useResolvedTheme } from "@/shared/theme/theme";
import { notifyError } from "@/shared/ui/notify";
import { Toaster } from "@/shared/ui/sonner";
import { queryClient } from "./query-client";
import { router } from "./router";

const SESSION_ENDED_MESSAGE = "Your session ended. Sign in again.";

function AppToaster() {
  const theme = useResolvedTheme();
  const isPhone = useMediaQuery(PHONE_QUERY);
  return <Toaster theme={theme} position={isPhone ? "top-center" : "bottom-right"} />;
}

export function AppProviders({ children }: { children: ReactNode }) {
  useEffect(
    () =>
      handleSessionEnded({
        clearCache: () => {
          queryClient.clear();
        },
        notify: () => {
          notifyError(SESSION_ENDED_MESSAGE);
        },
        navigate: (to) => router.navigate(to),
        currentLocation: () => window.location,
      }),
    [],
  );
  return (
    <QueryClientProvider client={queryClient}>
      <AnnouncerProvider>
        <ShortcutsProvider>
          {children}
          <AppToaster />
        </ShortcutsProvider>
      </AnnouncerProvider>
    </QueryClientProvider>
  );
}
