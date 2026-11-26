import { redirect, replace, type LoaderFunctionArgs } from "react-router";
import { decideAccess, type RouteAccess } from "@/shared/session/access";
import {
  parseLandingIntent,
  storeLandingIntent,
  withoutLandingParams,
} from "@/shared/session/landing-intent";
import { sessionQuery } from "@/shared/session/session-query";
import { queryClient } from "./query-client";

// A full load or Back/Forward has already put the requested URL in history, so the redirect
// replaces that entry; an in-app navigation hasn't touched history yet, so a push keeps the
// page the artist came from.
export function redirectFrom(request: Request, to: string): Response {
  const requested = new URL(request.url);
  const shown =
    requested.pathname === window.location.pathname && requested.search === window.location.search;
  return shown ? replace(to) : redirect(to);
}

export function guardLoader(access: RouteAccess) {
  return async ({ request }: LoaderFunctionArgs) => {
    const user = await queryClient.query(sessionQuery);
    const url = new URL(request.url);
    const account =
      user === null
        ? null
        : {
            email_verified: user.email_verified,
            onboarding_completed: user.profile.onboarding_completed,
          };
    const decision = decideAccess(access, account, url, url.origin);
    if (decision.kind === "redirect") {
      return redirectFrom(request, decision.to);
    }
    return null;
  };
}

export function prefetchSessionLoader() {
  return async () => {
    await queryClient.query(sessionQuery).catch(() => null);
    return null;
  };
}

export function landingIntentLoader({ request }: LoaderFunctionArgs) {
  const url = new URL(request.url);
  const intent = parseLandingIntent(url.searchParams);
  if (intent !== null) {
    storeLandingIntent(intent);
  }
  const cleaned = withoutLandingParams(url);
  if (cleaned !== null) {
    return redirectFrom(request, cleaned);
  }
  return null;
}
