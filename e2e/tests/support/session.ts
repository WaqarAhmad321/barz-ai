import {
  expect,
  type APIRequestContext,
  type BrowserContext,
  type Page,
  type Route,
} from "@playwright/test";
import {
  API,
  SETUP_API,
  authAvailable,
  createArtist,
  signInByApi,
  signInThroughPage,
  writeHeaders,
} from "./stack.js";
import type { Artist } from "./stack.js";

export interface AccountState {
  readonly verified: boolean;
  readonly onboarded: boolean;
}

export const READY: AccountState = { verified: true, onboarded: true };

export interface ArtistSession {
  readonly mode: "api" | "stub";
  userId(): Promise<string>;
  signIn(): Promise<void>;
  signInThroughPage(page: Page): Promise<void>;
  completeOnboarding(): Promise<void>;
  endEverywhere(): Promise<void>;
}

const STUB_USER_ID = "65f1c0ffee0123456789abce";
const ME_ROUTE = `**${API}/me`;
const PROFILE_ROUTE = `**${API}/me/profile`;
const CURRENT_SESSION_ROUTE = `**${API}/auth/sessions/current`;
const NO_CONTENT = 204;
const UNAUTHENTICATED = 401;

const unauthenticatedProblem = {
  type: "urn:barz:problem:unauthenticated",
  title: "Unauthenticated",
  status: UNAUTHENTICATED,
  detail: "Sign in to continue.",
  code: "unauthenticated",
  request_id: "3f9a2c1e-0b7d-4e8a-9c6f-1a2b3c4d5e6f",
};

function fulfillUnauthenticated(route: Route): Promise<void> {
  return route.fulfill({
    status: UNAUTHENTICATED,
    json: unauthenticatedProblem,
    contentType: "application/problem+json",
  });
}

class ApiSession implements ArtistSession {
  readonly mode = "api";

  private readonly context: BrowserContext;
  private readonly elsewhere: APIRequestContext;
  private readonly artist: Artist;

  constructor(context: BrowserContext, elsewhere: APIRequestContext, artist: Artist) {
    this.context = context;
    this.elsewhere = elsewhere;
    this.artist = artist;
  }

  async userId(): Promise<string> {
    const me: unknown = await (await this.context.request.get(`${API}/me`)).json();
    return typeof me === "object" && me !== null && "id" in me ? String(me.id) : "";
  }

  signIn(): Promise<void> {
    return signInByApi(this.context.request, this.artist);
  }

  signInThroughPage(page: Page): Promise<void> {
    return signInThroughPage(page, this.artist);
  }

  async completeOnboarding(): Promise<void> {
    const profile = {
      artist_name: "Raat Ka Raja",
      languages: ["roman_urdu"],
      genres: ["desi_hip_hop"],
    };
    expect(
      (
        await this.context.request.patch(`${SETUP_API}/me/profile`, {
          data: profile,
          headers: writeHeaders(),
        })
      ).ok(),
    ).toBe(true);
  }

  async endEverywhere(): Promise<void> {
    await signInByApi(this.elsewhere, this.artist);
    expect(
      (await this.elsewhere.delete(`${SETUP_API}/auth/sessions`, { headers: writeHeaders() })).ok(),
    ).toBe(true);
  }
}

// Stands in for GET /me, sign-out and the profile save while the auth lane's endpoints don't exist yet.
class StubSession implements ArtistSession {
  readonly mode = "stub";
  private readonly verified: boolean;
  private onboarded: boolean;
  private signedIn = false;

  constructor(state: AccountState) {
    this.verified = state.verified;
    this.onboarded = state.onboarded;
  }

  async install(context: BrowserContext): Promise<void> {
    await context.route(ME_ROUTE, (route) =>
      this.signedIn ? route.fulfill({ json: this.user() }) : fulfillUnauthenticated(route),
    );
    await context.route(PROFILE_ROUTE, (route) =>
      this.signedIn ? route.fallback() : fulfillUnauthenticated(route),
    );
    await context.route(CURRENT_SESSION_ROUTE, (route) => {
      if (route.request().method() !== "DELETE") {
        return route.fallback();
      }
      this.signedIn = false;
      return route.fulfill({ status: NO_CONTENT });
    });
  }

  private user() {
    return {
      id: STUB_USER_ID,
      email: "artist@barz.test",
      email_verified: this.verified,
      profile: {
        artist_name: this.onboarded ? "Raat Ka Raja" : null,
        avatar_url: null,
        onboarding_completed: this.onboarded,
      },
    };
  }

  userId(): Promise<string> {
    return Promise.resolve(STUB_USER_ID);
  }

  signIn(): Promise<void> {
    this.signedIn = true;
    return Promise.resolve();
  }

  async signInThroughPage(page: Page): Promise<void> {
    this.signedIn = true;
    await page.reload();
  }

  completeOnboarding(): Promise<void> {
    this.onboarded = true;
    return Promise.resolve();
  }

  endEverywhere(): Promise<void> {
    this.signedIn = false;
    return Promise.resolve();
  }
}

// Uses the real auth API once GET /me answers 401 signed out; until then it stubs the session in
// the browser, so the guards, redirects and shell are exercised either way.
export async function openArtistSession(
  context: BrowserContext,
  request: APIRequestContext,
  state: AccountState = READY,
): Promise<ArtistSession> {
  if (await authAvailable(request)) {
    return new ApiSession(context, request, await createArtist(request, state));
  }
  const session = new StubSession(state);
  await session.install(context);
  return session;
}
