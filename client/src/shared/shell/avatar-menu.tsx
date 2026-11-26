import { useQueryClient } from "@tanstack/react-query";
import { CircleUser, FileText, LogOut, Settings } from "lucide-react";
import { useState } from "react";
import { Link, useNavigate } from "react-router";
import { toApiError } from "@/shared/api/api-error";
import { cn } from "@/shared/lib/utils";
import { useSession, type SessionUser } from "@/shared/session/session-query";
import { displayNameFor, initialsFor } from "./account-label";
import { signOut } from "@/shared/session/sign-out";
import { setThemeChoice, themeChoice, useThemeChoice } from "@/shared/theme/theme";
import { Avatar, AvatarFallback, AvatarImage } from "@/shared/ui/avatar";
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuGroup,
  DropdownMenuItem,
  DropdownMenuLabel,
  DropdownMenuRadioGroup,
  DropdownMenuRadioItem,
  DropdownMenuSeparator,
  DropdownMenuTrigger,
} from "@/shared/ui/dropdown-menu";
import { notifyError } from "@/shared/ui/notify";

const ICON_STROKE = 1.75;
const THEME_LABELS = { system: "System", light: "Light", dark: "Dark" } as const;

export function UserAvatar({ user, className }: { user: SessionUser | null; className?: string }) {
  const avatarUrl = user?.profile.avatar_url ?? null;
  return (
    <Avatar aria-hidden className={cn("size-8", className)}>
      {avatarUrl !== null && <AvatarImage src={avatarUrl} alt="" />}
      <AvatarFallback>{initialsFor(user)}</AvatarFallback>
    </Avatar>
  );
}

export function AvatarMenu({
  showName = false,
  side = "bottom",
  className,
}: {
  showName?: boolean;
  side?: "bottom" | "right" | "top";
  className?: string;
}) {
  const user = useSession();
  const theme = useThemeChoice();
  const queryClient = useQueryClient();
  const navigate = useNavigate();
  const [signingOut, setSigningOut] = useState(false);

  const startSignOut = () => {
    setSigningOut(true);
    signOut(queryClient).then(
      () => {
        void navigate("/sign-in", { replace: true });
      },
      (error: unknown) => {
        setSigningOut(false);
        notifyError(toApiError(error));
      },
    );
  };

  return (
    <DropdownMenu>
      <DropdownMenuTrigger
        className={cn(
          "flex min-h-11 min-w-11 items-center gap-3 rounded-sm px-1.5 text-left text-ink-soft transition-colors duration-micro hover:bg-raised hover:text-ink",
          className,
        )}
      >
        <UserAvatar user={user} />
        <span
          className={showName ? "min-w-0 flex-1 truncate type-ui text-ink" : "sr-only"}
          data-rail-label={showName ? "" : undefined}
        >
          {displayNameFor(user)}
          <span className="sr-only">, account menu</span>
        </span>
      </DropdownMenuTrigger>
      <DropdownMenuContent side={side} align="end" className="w-64">
        <DropdownMenuLabel className="flex flex-col gap-0.5">
          <span className="truncate type-heading text-ink">{displayNameFor(user)}</span>
          {user !== null && <span className="truncate type-label">{user.email}</span>}
        </DropdownMenuLabel>
        <DropdownMenuSeparator />
        <DropdownMenuGroup>
          <DropdownMenuItem asChild>
            <Link to="/profile">
              <CircleUser strokeWidth={ICON_STROKE} />
              Profile
            </Link>
          </DropdownMenuItem>
          <DropdownMenuItem asChild>
            <Link to="/settings">
              <Settings strokeWidth={ICON_STROKE} />
              Settings
            </Link>
          </DropdownMenuItem>
        </DropdownMenuGroup>
        <DropdownMenuSeparator />
        <DropdownMenuLabel className="type-label">Theme</DropdownMenuLabel>
        <DropdownMenuRadioGroup
          value={theme}
          onValueChange={(value) => {
            const parsed = themeChoice.safeParse(value);
            if (parsed.success) {
              setThemeChoice(parsed.data);
            }
          }}
        >
          {themeChoice.options.map((option) => (
            <DropdownMenuRadioItem key={option} value={option}>
              {THEME_LABELS[option]}
            </DropdownMenuRadioItem>
          ))}
        </DropdownMenuRadioGroup>
        <DropdownMenuSeparator />
        <DropdownMenuItem asChild>
          <Link to="/credits">
            <FileText strokeWidth={ICON_STROKE} />
            Credits
          </Link>
        </DropdownMenuItem>
        <DropdownMenuItem
          disabled={signingOut}
          onSelect={(event) => {
            event.preventDefault();
            startSignOut();
          }}
        >
          <LogOut strokeWidth={ICON_STROKE} />
          {signingOut ? "Signing out…" : "Sign out"}
        </DropdownMenuItem>
      </DropdownMenuContent>
    </DropdownMenu>
  );
}
