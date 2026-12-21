import { useQueryClient } from "@tanstack/react-query";
import { useEffect } from "react";
import { Outlet, useMatch, useNavigate } from "react-router";
import { PageTitleProvider } from "@/shared/a11y/page-title";
import { MAIN_CONTENT_ID } from "@/shared/a11y/page-title-utils";
import { SkipLink } from "@/shared/a11y/skip-link";
import { cn } from "@/shared/lib/utils";
import { onSignedOutElsewhere } from "@/shared/session/sign-out";
import { SONG_ROUTE_PATTERN, STUDIO_MAIN_ID } from "@/shared/studio/studio-steps";
import { OfflineBanner } from "../shell/offline-banner";

export function RootLayout() {
  const inSong = useMatch(SONG_ROUTE_PATTERN) !== null;
  const queryClient = useQueryClient();
  const navigate = useNavigate();

  useEffect(
    () =>
      onSignedOutElsewhere(() => {
        queryClient.clear();
        void navigate("/sign-in", { replace: true });
      }),
    [queryClient, navigate],
  );

  return (
    <PageTitleProvider>
      <div
        className={cn(
          "flex flex-col bg-page text-ink",
          inSong ? "h-svh overflow-hidden" : "min-h-svh",
        )}
      >
        <SkipLink
          targetId={inSong ? STUDIO_MAIN_ID : MAIN_CONTENT_ID}
          label={inSong ? "Skip to editor" : "Skip to main content"}
        />
        <OfflineBanner />
        <Outlet />
      </div>
    </PageTitleProvider>
  );
}
