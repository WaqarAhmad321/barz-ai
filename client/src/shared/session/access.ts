import { signInPathFor } from "@/shared/api/http";
import { safeNextPath } from "./safe-next-path";

export type RouteAccess = "guest" | "public" | "onboarding" | "app";

export interface AccountState {
  readonly email_verified: boolean;
  readonly onboarding_completed: boolean;
}

export type AccessDecision = { kind: "allow" } | { kind: "redirect"; to: string };

export interface GuardLocation {
  readonly pathname: string;
  readonly search: string;
}

export const VERIFY_EMAIL_PATH = "/verify-email";
export const ONBOARDING_PATH = "/onboarding";
export const HOME_PATH = "/";

const allow: AccessDecision = { kind: "allow" };

function redirectTo(to: string): AccessDecision {
  return { kind: "redirect", to };
}

export function decideAccess(
  access: RouteAccess,
  account: AccountState | null,
  location: GuardLocation,
  origin: string,
): AccessDecision {
  switch (access) {
    case "public":
      return allow;
    case "guest": {
      if (account === null) {
        return allow;
      }
      const next = new URLSearchParams(location.search).get("next");
      return redirectTo(safeNextPath(next, origin));
    }
    case "onboarding":
      if (account === null) {
        return redirectTo(signInPathFor(location));
      }
      if (!account.email_verified) {
        return redirectTo(VERIFY_EMAIL_PATH);
      }
      return account.onboarding_completed ? redirectTo(HOME_PATH) : allow;
    case "app":
      if (account === null) {
        return redirectTo(signInPathFor(location));
      }
      if (!account.email_verified) {
        return redirectTo(VERIFY_EMAIL_PATH);
      }
      return account.onboarding_completed ? allow : redirectTo(ONBOARDING_PATH);
  }
}
