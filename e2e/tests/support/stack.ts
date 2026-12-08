import { readdir, readFile } from "node:fs/promises";
import path from "node:path";
import { expect, type APIRequestContext, type Page } from "@playwright/test";

export const API = "/api/v1";
// Setup calls (accounts, sign-in, profiles) go straight to the API, not through the web tier: the
// CI stack's Caddy replaces X-Forwarded-For, so every test would count as one address against the
// per-address auth limits. Cookies ignore the port, so a session made here reaches the app's pages.
export const SETUP_API = `http://localhost:${process.env.E2E_API_PORT ?? "3000"}/api/v1`;
const APP_ORIGIN = `http://localhost:${process.env.E2E_APP_PORT ?? "5173"}`;
const OCTET_RANGE = 256;

function randomOctet(): number {
  return Math.floor(Math.random() * OCTET_RANGE);
}

// Sign-up allows 20 per IP an hour, so each helper call comes from its own address; the e2e
// server trusts one proxy hop (playwright.config.ts) and reads it from X-Forwarded-For.
export function writeHeaders(): Record<string, string> {
  return {
    Origin: APP_ORIGIN,
    "X-Forwarded-For": `10.${randomOctet()}.${randomOctet()}.${randomOctet()}`,
  };
}
const REPO_ROOT = path.resolve(import.meta.dirname, "..", "..", "..");
const MAIL_DIR = path.join(REPO_ROOT, ".data", "mail-e2e");
export const PASSWORD = "night-studio-bars-42";
const UNAUTHENTICATED = 401;
const MAIL_POLL_MS = 250;
const MAIL_TIMEOUT_MS = 10_000;

export const WAITS_ON_AUTH =
  "waits on the auth lane: GET /me answers 401 and the auth endpoints exist";
export const WAITS_ON_SONGS = "waits on the songs lane: /songs and the studio editor";

export async function authAvailable(request: APIRequestContext): Promise<boolean> {
  const response = await request.get(`${API}/me`);
  return response.status() === UNAUTHENTICATED;
}

// Studio routes answer 401 before routing when signed out, so only a signed-in artist sees a 404.
export async function songsAvailable(signedIn: APIRequestContext): Promise<boolean> {
  const response = await signedIn.get(`${API}/songs`);
  return response.status() !== 404;
}

export interface Artist {
  readonly email: string;
  readonly password: string;
}

export function uniqueEmail(): string {
  return `artist-${Date.now()}-${Math.random().toString(36).slice(2, 8)}@barz.test`;
}

function findToken(value: unknown): string | null {
  if (typeof value === "string") {
    const match = /#token=([^&\s"]+)/.exec(value);
    return match?.[1] ?? null;
  }
  if (value !== null && typeof value === "object") {
    for (const nested of Object.values(value)) {
      const token = findToken(nested);
      if (token !== null) {
        return token;
      }
    }
  }
  return null;
}

export type MailedTokenTemplate = "verify_email" | "reset_password";

// The mail transport names files by timestamp, so the last match is the newest link.
export async function mailedToken(email: string, template: MailedTokenTemplate): Promise<string> {
  const deadline = Date.now() + MAIL_TIMEOUT_MS;
  while (Date.now() < deadline) {
    const files = (await readdir(MAIL_DIR).catch(() => [])).filter((name) =>
      name.endsWith(".json"),
    );
    for (const file of files.sort().reverse()) {
      const message: unknown = JSON.parse(await readFile(path.join(MAIL_DIR, file), "utf8"));
      const matches =
        typeof message === "object" &&
        message !== null &&
        "template" in message &&
        message.template === template &&
        "to" in message &&
        message.to === email;
      const token = matches ? findToken(message) : null;
      if (token !== null) {
        return token;
      }
    }
    await new Promise((resolve) => setTimeout(resolve, MAIL_POLL_MS));
  }
  throw new Error(`No ${template} email reached ${MAIL_DIR} for ${email}.`);
}

export async function createArtist(
  request: APIRequestContext,
  state: { verified: boolean; onboarded: boolean },
): Promise<Artist> {
  const artist = { email: uniqueEmail(), password: PASSWORD };
  expect(
    (
      await request.post(`${SETUP_API}/auth/accounts`, { data: artist, headers: writeHeaders() })
    ).status(),
  ).toBe(202);
  if (state.verified) {
    const token = await mailedToken(artist.email, "verify_email");
    expect(
      (
        await request.post(`${SETUP_API}/auth/email-verifications`, {
          data: { token },
          headers: writeHeaders(),
        })
      ).ok(),
    ).toBe(true);
  }
  if (state.onboarded) {
    await signInByApi(request, artist);
    const profile = {
      artist_name: "Raat Ka Raja",
      languages: ["roman_urdu"],
      genres: ["desi_hip_hop"],
    };
    expect(
      (
        await request.patch(`${SETUP_API}/me/profile`, { data: profile, headers: writeHeaders() })
      ).ok(),
    ).toBe(true);
    await request.delete(`${SETUP_API}/auth/sessions/current`, { headers: writeHeaders() });
  }
  return artist;
}

export async function signInByApi(request: APIRequestContext, artist: Artist): Promise<void> {
  expect(
    (
      await request.post(`${SETUP_API}/auth/sessions`, { data: artist, headers: writeHeaders() })
    ).status(),
  ).toBe(201);
}

export async function signInThroughPage(page: Page, artist: Artist): Promise<void> {
  await page.getByLabel("Email").fill(artist.email);
  await page.getByLabel("Password", { exact: true }).fill(artist.password);
  await page.getByRole("button", { name: /^(log in|sign in)$/i }).click();
}

// No screen calls a protected endpoint yet, so a journey sends one through the app's own axios
// instance and its 401 handling, which the Vite dev server serves at this module URL.
export async function setTheme(page: Page, choice: "dark" | "light" | "system"): Promise<void> {
  await page.evaluate(`window.localStorage.setItem("barz:theme", ${JSON.stringify(choice)})`);
}

export async function storedValue(
  page: Page,
  area: "localStorage" | "sessionStorage",
  key: string,
): Promise<unknown> {
  return page.evaluate(`window.${area}.getItem(${JSON.stringify(key)})`);
}

export async function storedKeys(
  page: Page,
  area: "localStorage" | "sessionStorage",
): Promise<unknown> {
  return page.evaluate(`Object.keys(window.${area})`);
}

export async function hasNoHorizontalScroll(page: Page): Promise<boolean> {
  const fits: unknown = await page.evaluate(
    "document.documentElement.scrollWidth <= window.innerWidth",
  );
  return fits === true;
}
