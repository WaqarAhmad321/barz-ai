import { createBrowserRouter, createMemoryRouter, type RouteObject } from "react-router";
import { afterEach, describe, expect, it } from "vitest";
import { LANDING_INTENT_KEY } from "@/shared/session/landing-intent";
import { sessionQuery, type SessionUser } from "@/shared/session/session-query";
import { guardLoader, landingIntentLoader, redirectFrom } from "./guards";
import { queryClient } from "./query-client";

type MemoryRouter = ReturnType<typeof createMemoryRouter>;

const SONG_ID = "65f1c0ffee0123456789abcd";
const SIGNED_IN_HAND_OFF = "/sign-up?service=record&bars=x";

const routes: RouteObject[] = [
  {
    path: "/",
    children: [
      {
        loader: guardLoader("guest"),
        children: [{ path: "sign-in" }, { path: "sign-up", loader: landingIntentLoader }],
      },
      { path: "verify-email" },
      { loader: guardLoader("onboarding"), children: [{ path: "onboarding" }] },
      {
        loader: guardLoader("app"),
        children: [
          { index: true },
          { path: "beats" },
          {
            path: "settings",
            children: [
              { index: true, loader: ({ request }) => redirectFrom(request, "/settings/account") },
              { path: "account" },
            ],
          },
          {
            path: "songs/:songId",
            children: [
              {
                index: true,
                loader: ({ params, request }) =>
                  redirectFrom(request, `/songs/${params.songId ?? ""}/write`),
              },
              { path: "write" },
            ],
          },
        ],
      },
      { path: "credits" },
    ],
  },
];

function artist(email_verified: boolean, onboarding_completed: boolean): SessionUser {
  return {
    id: "65f1c0ffee0123456789abcd",
    email: "artist@barz.test",
    email_verified,
    profile: { artist_name: null, avatar_url: null, onboarding_completed },
  };
}

function signedInAs(user: SessionUser | null): void {
  queryClient.setQueryData(sessionQuery.queryKey, user);
}

function settled(router: MemoryRouter): Promise<void> {
  const isIdle = () => router.state.initialized && router.state.navigation.state === "idle";
  return new Promise((resolve) => {
    if (isIdle()) {
      resolve();
      return;
    }
    const unsubscribe = router.subscribe(() => {
      if (isIdle()) {
        unsubscribe();
        resolve();
      }
    });
  });
}

async function fullLoad(path: string, from = "/credits"): Promise<MemoryRouter> {
  window.history.replaceState(null, "", path);
  const router = createMemoryRouter(routes, { initialEntries: [from, path], initialIndex: 1 });
  await settled(router);
  return router;
}

async function back(router: MemoryRouter): Promise<void> {
  await router.navigate(-1);
  await settled(router);
}

function navigated(router: MemoryRouter, act: () => void): Promise<void> {
  const before = router.state.location.key;
  const isDone = () =>
    router.state.location.key !== before && router.state.navigation.state === "idle";
  act();
  return new Promise((resolve) => {
    if (isDone()) {
      resolve();
      return;
    }
    const unsubscribe = router.subscribe(() => {
      if (isDone()) {
        unsubscribe();
        resolve();
      }
    });
  });
}

function windowPath(): string {
  return `${window.location.pathname}${window.location.search}`;
}

function shownPath(router: MemoryRouter): string {
  return `${router.state.location.pathname}${router.state.location.search}`;
}

afterEach(() => {
  queryClient.clear();
  window.history.replaceState(null, "", "/");
});

describe("guardLoader", () => {
  it("replaces a fully loaded guarded page with sign-in, so Back reaches the page before", async () => {
    signedInAs(null);
    const router = await fullLoad("/beats?x=1");
    expect(shownPath(router)).toBe("/sign-in?next=%2Fbeats%3Fx%3D1");
    expect(router.state.historyAction).toBe("REPLACE");
    await back(router);
    expect(shownPath(router)).toBe("/credits");
  });

  it("pushes sign-in on an in-app navigation, keeping the page the artist came from", async () => {
    signedInAs(null);
    window.history.replaceState(null, "", "/credits");
    const router = createMemoryRouter(routes, { initialEntries: ["/credits"] });
    await settled(router);
    await router.navigate("/beats");
    await settled(router);
    expect(shownPath(router)).toBe("/sign-in?next=%2Fbeats");
    expect(router.state.historyAction).toBe("PUSH");
    await back(router);
    expect(shownPath(router)).toBe("/credits");
  });

  it.each([
    ["/beats", artist(false, false), "/verify-email"],
    ["/onboarding", artist(false, false), "/verify-email"],
    ["/beats", artist(true, false), "/onboarding"],
    ["/onboarding", artist(true, true), "/"],
    ["/sign-in?next=%2Fbeats", artist(true, true), "/beats"],
    ["/sign-in?next=%2F..%2F%2Fevil.example", artist(true, true), "/"],
    ["/sign-up", artist(true, true), "/"],
  ])("sends %s to %s for the account state", async (path, user, expected) => {
    signedInAs(user);
    const router = await fullLoad(path);
    expect(shownPath(router)).toBe(expected);
  });

  it("lets a ready artist into the app", async () => {
    signedInAs(artist(true, true));
    const router = await fullLoad("/beats");
    expect(shownPath(router)).toBe("/beats");
  });
});

describe("redirectFrom through a redirect chain", () => {
  it.each([
    ["/verify-email", artist(false, false)],
    ["/onboarding", artist(true, false)],
    ["/", artist(true, true)],
  ])(
    "replaces every hop of a signed-in hand-off to %s, so Back skips the bars",
    async (expected, user) => {
      signedInAs(user);
      const router = await fullLoad(SIGNED_IN_HAND_OFF);
      expect(shownPath(router)).toBe(expected);
      expect(router.state.historyAction).toBe("REPLACE");
      await back(router);
      expect(shownPath(router)).toBe("/credits");
    },
  );

  it.each([
    ["/sign-in?next=%2Fsettings", artist(true, true), "/settings/account"],
    [`/sign-in?next=%2Fsongs%2F${SONG_ID}`, artist(true, true), `/songs/${SONG_ID}/write`],
    ["/settings", null, "/sign-in?next=%2Fsettings%2Faccount"],
    [`/songs/${SONG_ID}`, null, `/sign-in?next=%2Fsongs%2F${SONG_ID}%2Fwrite`],
  ])("replaces every hop from a fully loaded %s", async (path, user, expected) => {
    signedInAs(user);
    const router = await fullLoad(path);
    expect(shownPath(router)).toBe(expected);
    expect(router.state.historyAction).toBe("REPLACE");
    await back(router);
    expect(shownPath(router)).toBe("/credits");
  });

  it("pushes a chain that starts from an in-app link, keeping the page the artist came from", async () => {
    signedInAs(artist(true, true));
    window.history.replaceState(null, "", "/credits");
    const router = createMemoryRouter(routes, { initialEntries: ["/credits"] });
    await settled(router);
    await router.navigate("/sign-in?next=%2Fsettings");
    await settled(router);
    expect(shownPath(router)).toBe("/settings/account");
    expect(router.state.historyAction).toBe("PUSH");
    await back(router);
    expect(shownPath(router)).toBe("/credits");
  });

  it("leaves no browser history entry holding the bars after a signed-in hand-off", async () => {
    signedInAs(artist(false, false));
    window.history.replaceState(null, "", "/credits");
    window.history.pushState(null, "", SIGNED_IN_HAND_OFF);
    const router = createBrowserRouter(routes);
    try {
      await settled(router);
      expect(windowPath()).toBe("/verify-email");
      await navigated(router, () => {
        window.history.back();
      });
      expect(windowPath()).toBe("/credits");
      expect(shownPath(router)).toBe("/credits");
    } finally {
      router.dispose();
    }
  });
});

describe("landingIntentLoader", () => {
  it("keeps the valid hand-off and leaves no history entry holding the bars", async () => {
    signedInAs(null);
    const router = await fullLoad("/sign-up?service=record&bars=a%5Cnb&bpm=300");
    expect(shownPath(router)).toBe("/sign-up");
    expect(router.state.historyAction).toBe("REPLACE");
    expect(JSON.parse(window.sessionStorage.getItem(LANDING_INTENT_KEY) ?? "null")).toEqual({
      service: "record",
      bars: "a\nb",
    });
    await back(router);
    expect(shownPath(router)).toBe("/credits");
  });

  it("leaves a sign-up address without hand-off values alone", async () => {
    signedInAs(null);
    const router = await fullLoad("/sign-up");
    expect(shownPath(router)).toBe("/sign-up");
    expect(window.sessionStorage.getItem(LANDING_INTENT_KEY)).toBeNull();
  });
});
