import { useQuery, useQueryClient } from "@tanstack/react-query";
import { useEffect } from "react";
import { Outlet, useLocation, useMatch, useNavigate } from "react-router";
import { signInPathFor } from "@/shared/api/http";
import { MAIN_CONTENT_ID } from "@/shared/a11y/page-title-utils";
import { SONG_ROUTE_PATTERN } from "@/shared/studio/studio-tabs";
import { cn } from "@/shared/lib/utils";
import { sessionQuery } from "@/shared/session/session-query";
import { notifyError } from "@/shared/ui/notify";
import { TooltipProvider } from "@/shared/ui/tooltip";
import { BottomNav } from "./bottom-nav";
import { NavRail } from "./nav-rail";
import { PhoneTopBar } from "./phone-top-bar";
import { ShortcutsDialog } from "./shortcuts-dialog";

const SESSION_ENDED_MESSAGE = "Your session ended. Sign in again.";

function useLeaveWhenSignedOut(): void {
  const session = useQuery(sessionQuery);
  const queryClient = useQueryClient();
  const navigate = useNavigate();
  const location = useLocation();
  const signedOut = session.data === null;

  useEffect(() => {
    if (!signedOut) {
      return;
    }
    queryClient.clear();
    notifyError(SESSION_ENDED_MESSAGE);
    void navigate(signInPathFor(location), { replace: true });
  }, [signedOut, queryClient, navigate, location]);
}

export function AppShell() {
  const inSong = useMatch(SONG_ROUTE_PATTERN) !== null;
  useLeaveWhenSignedOut();
  return (
    <TooltipProvider>
      <div className={cn("flex flex-1 bg-page", inSong ? "min-h-0" : "min-h-svh")}>
        <NavRail inSong={inSong} />
        <div className="flex min-w-0 flex-1 flex-col">
          {!inSong && <PhoneTopBar />}
          <main
            id={MAIN_CONTENT_ID}
            className={cn(
              inSong
                ? "flex min-h-0 flex-1 flex-col"
                : "mx-auto w-full max-w-page flex-1 px-4 pt-6 pb-28 sm:px-8 md:pt-10 md:pb-16",
            )}
          >
            <Outlet />
          </main>
        </div>
        {!inSong && <BottomNav />}
        <ShortcutsDialog />
      </div>
    </TooltipProvider>
  );
}
