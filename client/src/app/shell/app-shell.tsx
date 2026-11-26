import { Outlet, useMatch } from "react-router";
import { MAIN_CONTENT_ID } from "@/shared/a11y/page-title-utils";
import { SONG_ROUTE_PATTERN } from "@/shared/studio/studio-tabs";
import { cn } from "@/shared/lib/utils";
import { TooltipProvider } from "@/shared/ui/tooltip";
import { BottomNav } from "./bottom-nav";
import { NavRail } from "./nav-rail";
import { PhoneTopBar } from "./phone-top-bar";
import { ShortcutsDialog } from "./shortcuts-dialog";

export function AppShell() {
  const inSong = useMatch(SONG_ROUTE_PATTERN) !== null;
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
