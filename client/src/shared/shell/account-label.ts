import type { SessionUser } from "@/shared/session/session-query";

export function initialsFor(user: SessionUser | null): string {
  const source = user?.profile.artist_name ?? user?.email ?? "";
  const words = source.split(/[\s@._-]+/).filter((word) => word !== "");
  const initials = words
    .slice(0, 2)
    .map((word) => word.charAt(0).toUpperCase())
    .join("");
  return initials === "" ? "?" : initials;
}

export function displayNameFor(user: SessionUser | null): string {
  return user?.profile.artist_name ?? user?.email ?? "Your account";
}
