import { ArrowLeft } from "lucide-react";
import type { ReactNode } from "react";
import { Link, NavLink, useNavigate } from "react-router";
import { cn } from "@/shared/lib/utils";
import { AvatarMenu } from "@/shared/shell/avatar-menu";
import { useShortcut } from "@/shared/shortcuts/shortcuts-context";
import { STUDIO_MAIN_ID, STUDIO_TABS, studioTabPath } from "./studio-tabs";

export interface StudioFrameProps {
  readonly songId: string;
  readonly title?: ReactNode;
  readonly status?: ReactNode;
  readonly saveState?: ReactNode;
  readonly beat?: ReactNode;
  readonly leftPanel?: ReactNode;
  readonly rightPanel?: ReactNode;
  readonly transport?: ReactNode;
  readonly children: ReactNode;
}

function TabShortcut({ songId, index }: { songId: string; index: number }) {
  const navigate = useNavigate();
  const tab = STUDIO_TABS[index];
  useShortcut({
    keys: tab?.keys ?? "",
    scope: "Studio",
    description: `Go to ${tab?.label ?? ""}`,
    enabled: tab !== undefined,
    handler: () => {
      if (tab !== undefined) {
        void navigate(studioTabPath(songId, tab.segment));
      }
    },
  });
  return null;
}

function StudioTabLinks({ songId, look }: { songId: string; look: "bar" | "bottom" }) {
  return (
    <ul className={cn("flex", look === "bar" ? "h-full gap-1" : "h-full w-full")}>
      {STUDIO_TABS.map((tab) => (
        <li key={tab.segment} className={cn("flex", look === "bottom" && "flex-1")}>
          <NavLink
            to={studioTabPath(songId, tab.segment)}
            className={({ isActive }) =>
              cn(
                "relative flex items-center justify-center type-ui text-ink-soft transition-colors duration-state hover:text-ink",
                look === "bar" ? "h-full px-3" : "min-h-11 w-full",
                isActive &&
                  "text-ink after:absolute after:inset-x-3 after:h-0.5 after:rounded-full after:bg-ink",
                isActive && (look === "bar" ? "after:bottom-0" : "after:top-0"),
              )
            }
          >
            {tab.label}
          </NavLink>
        </li>
      ))}
    </ul>
  );
}

export function StudioFrame({
  songId,
  title,
  status,
  saveState,
  beat,
  leftPanel,
  rightPanel,
  transport,
  children,
}: StudioFrameProps) {
  return (
    <div className="flex min-h-0 flex-1 flex-col bg-page">
      {STUDIO_TABS.map((tab, index) => (
        <TabShortcut key={tab.segment} songId={songId} index={index} />
      ))}
      <header className="flex h-topbar-phone shrink-0 items-center gap-2 border-b border-line bg-page px-2 md:h-topbar md:gap-4 md:px-4">
        <Link
          to="/"
          className="flex min-h-11 min-w-11 items-center justify-center gap-2 rounded-sm px-2 type-ui text-ink-soft hover:bg-raised hover:text-ink"
        >
          <ArrowLeft className="size-5" strokeWidth={1.75} aria-hidden />
          <span className="sr-only md:not-sr-only">Songs</span>
        </Link>
        <div className="flex min-w-0 flex-1 items-center gap-3 md:flex-none">
          {title}
          {status}
        </div>
        <nav aria-label="Song" className="hidden h-full md:block">
          <StudioTabLinks songId={songId} look="bar" />
        </nav>
        <div className="ml-auto flex items-center gap-2 md:gap-3">
          {saveState}
          <div className="hidden lg:block">{beat}</div>
          <AvatarMenu />
        </div>
      </header>

      <div className="flex min-h-0 flex-1">
        {leftPanel !== undefined && (
          <aside
            aria-label="Song outline"
            className="hidden w-rail shrink-0 overflow-y-auto border-r border-line bg-page lg:block"
          >
            {leftPanel}
          </aside>
        )}
        <div id={STUDIO_MAIN_ID} tabIndex={-1} className="min-w-0 flex-1 overflow-y-auto">
          {children}
        </div>
        {rightPanel !== undefined && (
          <aside
            aria-label="Studio panel"
            className="hidden w-panel shrink-0 overflow-y-auto border-l border-line bg-surface xl:block"
          >
            {rightPanel}
          </aside>
        )}
      </div>

      {transport !== undefined && (
        <div className="shrink-0 border-t border-line bg-surface">{transport}</div>
      )}
      <nav
        aria-label="Song"
        className="h-bottombar shrink-0 border-t border-line bg-surface pb-[env(safe-area-inset-bottom)] md:hidden"
      >
        <StudioTabLinks songId={songId} look="bottom" />
      </nav>
    </div>
  );
}
