import { readdir, readFile } from "node:fs/promises";
import path from "node:path";
import { expect, type APIRequestContext, type Page } from "@playwright/test";

export const API = "/api/v1";
const REPO_ROOT = path.resolve(import.meta.dirname, "..", "..", "..");
const MAIL_DIR = path.join(REPO_ROOT, ".data", "mail-e2e");
const PASSWORD = "night-studio-bars-42";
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

export async function songsAvailable(request: APIRequestContext): Promise<boolean> {
  const response = await request.get(`${API}/songs`);
  return response.status() !== 404;
}

export interface Artist {
  readonly email: string;
  readonly password: string;
}

function uniqueEmail(): string {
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

async function verificationToken(email: string): Promise<string> {
  const deadline = Date.now() + MAIL_TIMEOUT_MS;
  while (Date.now() < deadline) {
    const files = await readdir(MAIL_DIR).catch(() => []);
    for (const file of files.filter((name) => name.endsWith(".json"))) {
      const message: unknown = JSON.parse(await readFile(path.join(MAIL_DIR, file), "utf8"));
      if (JSON.stringify(message).includes(email)) {
        const token = findToken(message);
        if (token !== null) {
          return token;
        }
      }
    }
    await new Promise((resolve) => setTimeout(resolve, MAIL_POLL_MS));
  }
  throw new Error(`No verification email reached ${MAIL_DIR} for ${email}.`);
}

export async function createArtist(
  request: APIRequestContext,
  state: { verified: boolean; onboarded: boolean },
): Promise<Artist> {
  const artist = { email: uniqueEmail(), password: PASSWORD };
  expect((await request.post(`${API}/auth/accounts`, { data: artist })).status()).toBe(202);
  if (state.verified) {
    const token = await verificationToken(artist.email);
    expect((await request.post(`${API}/auth/email-verifications`, { data: { token } })).ok()).toBe(
      true,
    );
  }
  if (state.onboarded) {
    await signInByApi(request, artist);
    const profile = { artist_name: "Raat Ka Raja", languages: ["roman_urdu"], genres: ["hip_hop"] };
    expect((await request.patch(`${API}/me/profile`, { data: profile })).ok()).toBe(true);
    await request.delete(`${API}/auth/sessions/current`);
  }
  return artist;
}

export async function signInByApi(request: APIRequestContext, artist: Artist): Promise<void> {
  expect((await request.post(`${API}/auth/sessions`, { data: artist })).status()).toBe(201);
}

export async function signInThroughPage(page: Page, artist: Artist): Promise<void> {
  await page.getByLabel("Email").fill(artist.email);
  await page.getByLabel("Password", { exact: true }).fill(artist.password);
  await page.getByRole("button", { name: /^(log in|sign in)$/i }).click();
}

// No screen calls a protected endpoint yet, so a journey sends one through the app's own axios
// instance and its 401 handling, which the Vite dev server serves at this module URL.
const APP_HTTP_MODULE = "/src/shared/api/http.ts";

export async function saveProfileFromApp(page: Page): Promise<void> {
  await page.evaluate(
    `import(${JSON.stringify(APP_HTTP_MODULE)}).then(({ http }) =>
      http.patch("/me/profile", {}).then(() => undefined, () => undefined))`,
  );
}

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
