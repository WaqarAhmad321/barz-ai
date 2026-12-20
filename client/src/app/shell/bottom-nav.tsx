import { Plus } from "lucide-react";
import { NavLink } from "react-router";
import { cn } from "@/shared/lib/utils";
import {
  BEATS_NAV_ITEM,
  ICON_STROKE,
  IDEAS_NAV_ITEM,
  PROFILE_NAV_ITEM,
  STUDIO_NAV_ITEM,
  type NavItem,
} from "./nav-items";
import { useStartNewSong } from "./use-new-song";

function BottomLink({ item }: { item: NavItem }) {
  const Icon = item.icon;
  return (
    <NavLink
      to={item.to}
      end={item.end}
      className={({ isActive }) =>
        cn(
          "flex min-h-11 flex-1 flex-col items-center justify-center gap-0.5 type-label text-ink-soft",
          isActive && "text-ink [&>svg]:stroke-[2.25]",
        )
      }
    >
      <Icon className="size-6" strokeWidth={ICON_STROKE} aria-hidden />
      <span>{item.label}</span>
    </NavLink>
  );
}

export function BottomNav() {
  const startNewSong = useStartNewSong();
  return (
    <nav
      aria-label="Main"
      className="fixed inset-x-0 bottom-0 z-30 border-t border-line bg-surface pb-[env(safe-area-inset-bottom)] md:hidden"
    >
      <ul className="mx-auto flex h-bottombar max-w-md items-stretch px-2">
        <li className="flex flex-1">
          <BottomLink item={STUDIO_NAV_ITEM} />
        </li>
        <li className="flex flex-1">
          <BottomLink item={IDEAS_NAV_ITEM} />
        </li>
        <li className="flex flex-1">
          <BottomLink item={BEATS_NAV_ITEM} />
        </li>
        <li className="flex flex-1 items-center justify-center">
          <button
            type="button"
            onClick={startNewSong}
            className="flex size-11 items-center justify-center rounded-full bg-ink text-page"
            aria-label="New song"
          >
            <Plus className="size-6" strokeWidth={2} aria-hidden />
          </button>
        </li>
        <li className="flex flex-1">
          <BottomLink item={PROFILE_NAV_ITEM} />
        </li>
      </ul>
    </nav>
  );
}
