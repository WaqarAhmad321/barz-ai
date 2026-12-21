import { AudioWaveform, CircleUser, House, Lightbulb, type LucideIcon } from "lucide-react";

export interface NavItem {
  readonly to: string;
  readonly label: string;
  readonly icon: LucideIcon;
  readonly end: boolean;
}

export const STUDIO_NAV_ITEM: NavItem = { to: "/", label: "Studio", icon: House, end: true };
export const IDEAS_NAV_ITEM: NavItem = {
  to: "/ideas",
  label: "Ideas",
  icon: Lightbulb,
  end: false,
};
export const BEATS_NAV_ITEM: NavItem = {
  to: "/beats",
  label: "Beats",
  icon: AudioWaveform,
  end: false,
};
export const PROFILE_NAV_ITEM: NavItem = {
  to: "/profile",
  label: "Profile",
  icon: CircleUser,
  end: false,
};

export const RAIL_NAV_ITEMS: readonly NavItem[] = [STUDIO_NAV_ITEM, IDEAS_NAV_ITEM, BEATS_NAV_ITEM];
export const ICON_STROKE = 1.75;
