import { expect, test } from "@playwright/test";
import {
  authAvailable,
  createArtist,
  signInThroughPage,
  storedValue,
  WAITS_ON_AUTH,
} from "./support/stack.js";

test("E2E-UI-15 the landing hand-off is kept and cleaned from the address", async ({ page }) => {
  await page.goto("/sign-up?service=record&bars=a%5Cnb&bpm=300");
  await expect(page).toHaveURL(/\/sign-up$/);
  const stored = await storedValue(page, "sessionStorage", "barz:landing-intent");
  expect(typeof stored === "string" ? JSON.parse(stored) : null).toEqual({
    service: "record",
    bars: "a\nb",
  });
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
