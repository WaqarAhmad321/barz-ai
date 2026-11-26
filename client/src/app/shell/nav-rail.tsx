import { PanelLeftClose, PanelLeftOpen, Plus } from "lucide-react";
import { useState } from "react";
import { Link, NavLink } from "react-router";
import { cn } from "@/shared/lib/utils";
import { DESKTOP_QUERY, useMediaQuery } from "@/shared/lib/use-media-query";
import { AvatarMenu } from "@/shared/shell/avatar-menu";
import { BrandMark, Wordmark } from "@/shared/shell/wordmark";
import { Tooltip, TooltipContent, TooltipTrigger } from "@/shared/ui/tooltip";
import { ICON_STROKE, RAIL_NAV_ITEMS, type NavItem } from "./nav-items";
import { useStartNewSong } from "./use-new-song";

type RailMode = "expanded" | "compact";

function RailTooltip({
  label,
  mode,
  children,
}: {
  label: string;
  mode: RailMode;
  children: React.ReactElement;
}) {
  if (mode === "expanded") {
    return children;
  }
  return (
    <Tooltip>
      <TooltipTrigger asChild>{children}</TooltipTrigger>
      <TooltipContent
        side="right"
        className="group-hover/rail:hidden group-focus-within/rail:hidden"
      >
        {label}
      </TooltipContent>
    </Tooltip>
  );
}

const labelClass =
  "truncate transition-opacity duration-state ease-standard data-[mode=compact]:opacity-0 data-[mode=compact]:group-hover/rail:opacity-100 data-[mode=compact]:group-focus-within/rail:opacity-100";

function RailLink({ item, mode }: { item: NavItem; mode: RailMode }) {
  const Icon = item.icon;
  return (
    <RailTooltip label={item.label} mode={mode}>
      <NavLink
        to={item.to}
        end={item.end}
        className={({ isActive }) =>
          cn(
            "relative flex h-11 items-center gap-3 rounded-sm px-3 type-ui text-ink-soft transition-colors duration-micro hover:bg-raised hover:text-ink",
            isActive &&
              "bg-raised text-ink before:absolute before:top-1/2 before:-left-3 before:h-4 before:w-[3px] before:-translate-y-1/2 before:rounded-r-xs before:bg-ink",
          )
        }
      >
        <Icon className="size-5 shrink-0" strokeWidth={ICON_STROKE} aria-hidden />
        <span className={labelClass} data-mode={mode}>
          {item.label}
        </span>
      </NavLink>
    </RailTooltip>
  );
}

export function NavRail({ inSong }: { inSong: boolean }) {
  const isDesktop = useMediaQuery(DESKTOP_QUERY);
  const [pinned, setPinned] = useState(false);
  const startNewSong = useStartNewSong();
  const autoExpanded = isDesktop && !inSong;
  const mode: RailMode = autoExpanded || pinned ? "expanded" : "compact";

  return (
    <div
      className={cn(
        "relative hidden shrink-0 md:block",
        mode === "expanded" ? "w-rail" : "w-rail-collapsed",
      )}
    >
      <nav
        aria-label="Main"
        className={cn(
          "group/rail sticky top-0 z-30 flex h-svh flex-col gap-6 border-r border-line bg-page px-3 py-4",
          mode === "expanded"
            ? "w-rail"
            : "w-rail-collapsed hover:w-rail hover:bg-surface hover:shadow-float focus-within:w-rail focus-within:bg-surface focus-within:shadow-float",
        )}
      >
        <Link
          to="/"
          className="flex h-10 items-center gap-3 rounded-sm px-1.5"
          aria-label="BARZ AI, your studio"
        >
          {mode === "expanded" ? <Wordmark className="ml-1.5 h-5" label="BARZ" /> : <BrandMark />}
        </Link>

        <RailTooltip label="New song" mode={mode}>
          <button
            type="button"
            onClick={startNewSong}
            className="flex h-11 items-center gap-3 rounded-sm border border-control bg-surface px-3 type-ui text-ink transition-colors duration-micro hover:bg-raised"
          >
            <Plus className="size-5 shrink-0" strokeWidth={ICON_STROKE} aria-hidden />
            <span className={labelClass} data-mode={mode}>
              New song
            </span>
          </button>
        </RailTooltip>

        <ul className="flex flex-col gap-1">
          {RAIL_NAV_ITEMS.map((item) => (
            <li key={item.to}>
              <RailLink item={item} mode={mode} />
            </li>
          ))}
        </ul>

        <div className="mt-auto flex flex-col gap-2">
          {!autoExpanded && (
            <RailTooltip label={pinned ? "Collapse navigation" : "Expand navigation"} mode={mode}>
              <button
                type="button"
                aria-expanded={mode === "expanded"}
                aria-label={pinned ? "Collapse navigation" : "Expand navigation"}
                onClick={() => {
                  setPinned((current) => !current);
                }}
                className="flex h-11 items-center gap-3 rounded-sm px-3 text-ink-soft transition-colors duration-micro hover:bg-raised hover:text-ink"
              >
                {pinned ? (
                  <PanelLeftClose
                    className="size-5 shrink-0"
                    strokeWidth={ICON_STROKE}
                    aria-hidden
                  />
                ) : (
                  <PanelLeftOpen
                    className="size-5 shrink-0"
                    strokeWidth={ICON_STROKE}
                    aria-hidden
                  />
                )}
              </button>
            </RailTooltip>
          )}
          <AvatarMenu showName={mode === "expanded"} side="right" className="w-full" />
        </div>
      </nav>
    </div>
  );
}
