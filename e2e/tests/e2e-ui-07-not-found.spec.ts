import { expect, test } from "@playwright/test";
import { openArtistSession } from "./support/session.js";
import { songsAvailable, WAITS_ON_SONGS } from "./support/stack.js";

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
  context,
  request,
}) => {
  const session = await openArtistSession(context, request);
  await session.signIn();
  await page.goto("/no/such/page");
  await page.getByRole("link", { name: "Go to your studio" }).click();
  await expect(page).toHaveURL("/");
});

test("E2E-UI-07 an unknown song shows the in-shell state", async ({ page, context, request }) => {
  const session = await openArtistSession(context, request);
  await session.signIn();
  test.skip(!(await songsAvailable(context.request)), WAITS_ON_SONGS);
  await page.goto("/songs/65f1c0ffee0123456789abcd/write");
  await expect(page.getByText(/isn't in your studio/)).toBeVisible();
  // Inside a song the studio's own rail and back link replace the app rail (Studio v2).
  await expect(page.getByRole("navigation", { name: "Song" })).toBeVisible();
  await page.getByRole("link", { name: "Songs", exact: true }).click();
  await expect(page).toHaveURL("/");
});
