import { expect, test, type BrowserContext, type Page } from "@playwright/test";
import { openArtistSession } from "./support/session.js";
import {
  authAvailable,
  createArtist,
  signInThroughPage,
  storedValue,
  WAITS_ON_AUTH,
} from "./support/stack.js";

const LANDING_PAGE = "https://landing.barz.test/";
const HAND_OFF = "http://localhost:5173/sign-up?service=record&bars=a%5Cnb&bpm=300";

async function followHandOff(page: Page, context: BrowserContext): Promise<number> {
  await context.route(LANDING_PAGE, (route) =>
    route.fulfill({
      contentType: "text/html",
      body: `<!doctype html><title>BARZ AI</title><a href="${HAND_OFF}">Start writing</a>`,
    }),
  );
  await page.goto(LANDING_PAGE);
  const entriesBefore: unknown = await page.evaluate("history.length");
  await page.getByRole("link", { name: "Start writing" }).click();
  return Number(entriesBefore);
}

test("E2E-UI-15 the landing hand-off is kept and cleaned from the address", async ({
  page,
  context,
}) => {
  const entriesBefore = await followHandOff(page, context);
  await expect(page).toHaveURL(/\/sign-up$/);
  const stored = await storedValue(page, "sessionStorage", "barz:landing-intent");
  expect(typeof stored === "string" ? JSON.parse(stored) : null).toEqual({
    service: "record",
    bars: "a\nb",
  });

  expect(await page.evaluate("history.length")).toBe(entriesBefore + 1);
  await page.goBack();
  await expect(page).toHaveURL(LANDING_PAGE);
  await page.goForward();
  await expect(page).toHaveURL(/\/sign-up$/);
});

test("E2E-UI-15 a signed-in artist's hand-off redirects on without keeping the bars", async ({
  page,
  context,
  request,
}) => {
  const session = await openArtistSession(context, request, { verified: false, onboarded: false });
  await session.signIn();
  const entriesBefore = await followHandOff(page, context);
  await expect(page).toHaveURL("/verify-email");

  expect(await page.evaluate("history.length")).toBe(entriesBefore + 1);
  await page.goBack();
  await expect(page).toHaveURL(LANDING_PAGE);
  await page.goForward();
  await expect(page).toHaveURL("/verify-email");
});

test("E2E-UI-15 another artist signing in clears the hand-off", async ({ page, request }) => {
  test.skip(!(await authAvailable(request)), WAITS_ON_AUTH);
  const other = await createArtist(request, { verified: true, onboarded: true });
  await page.goto("/sign-up?service=write&bars=Gira%20tha%20jab&bpm=92");
  await page.goto("/sign-in");
  await signInThroughPage(page, other);
  await expect(page).toHaveURL("/");
  expect(await storedValue(page, "sessionStorage", "barz:landing-intent")).toBeNull();
});
