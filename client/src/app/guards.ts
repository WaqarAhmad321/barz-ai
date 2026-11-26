import { redirect, replace, type LoaderFunctionArgs } from "react-router";
import { decideAccess, type RouteAccess } from "@/shared/session/access";
import {
  parseLandingIntent,
  storeLandingIntent,
  withoutLandingParams,
} from "@/shared/session/landing-intent";
import { sessionQuery } from "@/shared/session/session-query";
import { queryClient } from "./query-client";

interface ReplacedChain {
  readonly shown: string;
  readonly targets: ReadonlySet<string>;
}

// React Router commits only the last hop's history action, and the window keeps showing the
// first URL until the chain settles, so later hops must know the chain started with a replace.
// A hop's loaders run in parallel and the deepest redirect wins, so every target is kept.
let replacedChain: ReplacedChain = { shown: "", targets: new Set() };

function pathWithSearch(href: string): string {
  const url = new URL(href, window.location.origin);
  return `${url.pathname}${url.search}`;
}

function continuesReplacedChain(shown: string, requested: string): boolean {
  return replacedChain.shown === shown && replacedChain.targets.has(requested);
}

function rememberReplace(shown: string, to: string): void {
  const targets = replacedChain.shown === shown ? replacedChain.targets : [];
  replacedChain = { shown, targets: new Set([...targets, to]) };
}

// A full load or Back/Forward has already put the requested URL in history, so the redirect
// replaces that entry, and so does every later hop of that chain; an in-app navigation hasn't
// touched history yet, so a push keeps the page the artist came from.
export function redirectFrom(request: Request, to: string): Response {
  const shown = pathWithSearch(window.location.href);
  const requested = pathWithSearch(request.url);
  if (requested !== shown && !continuesReplacedChain(shown, requested)) {
    return redirect(to);
  }
  rememberReplace(shown, pathWithSearch(to));
  return replace(to);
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
