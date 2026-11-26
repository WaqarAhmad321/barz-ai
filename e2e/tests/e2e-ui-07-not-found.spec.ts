import { expect, test } from "@playwright/test";
import {
  authAvailable,
  createArtist,
  signInThroughPage,
  songsAvailable,
  WAITS_ON_AUTH,
  WAITS_ON_SONGS,
} from "./support/stack.js";

test("E2E-UI-07 an unknown address signed out offers sign in", async ({ page }) => {
  await page.goto("/no/such/page");
  await expect(
    page.getByRole("heading", { level: 1, name: "This page isn't in the studio." }),
  ).toBeVisible();
  await page.getByRole("link", { name: "Sign in" }).click();
  await expect(page).toHaveURL(/\/sign-in/);
});

test("E2E-UI-07 an unknown address signed in goes back to the studio", async ({
  page,
  request,
}) => {
  test.skip(!(await authAvailable(request)), WAITS_ON_AUTH);
  const artist = await createArtist(page.request, { verified: true, onboarded: true });
  await page.goto("/sign-in");
  await signInThroughPage(page, artist);
  await page.goto("/no/such/page");
  await page.getByRole("link", { name: "Go to your studio" }).click();
  await expect(page).toHaveURL("/");
});

test("E2E-UI-07 an unknown song shows the in-shell state", async ({ page, request }) => {
  test.skip(
    !(await authAvailable(request)) || !(await songsAvailable(request)),
    `${WAITS_ON_AUTH}; ${WAITS_ON_SONGS}`,
  );
  const artist = await createArtist(page.request, { verified: true, onboarded: true });
  await page.goto("/sign-in?next=/songs/65f1c0ffee0123456789abcd/write");
  await signInThroughPage(page, artist);
  await expect(page.getByText(/isn't in your studio/)).toBeVisible();
  await expect(page.getByRole("navigation", { name: "Main" })).toBeVisible();
});
