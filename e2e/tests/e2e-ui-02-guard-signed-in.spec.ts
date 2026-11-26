import { expect, test } from "@playwright/test";
import { authAvailable, createArtist, signInByApi, WAITS_ON_AUTH } from "./support/stack.js";

test("E2E-UI-02 guest pages send a signed-in artist on", async ({ page, request }) => {
  test.skip(!(await authAvailable(request)), WAITS_ON_AUTH);
  const artist = await createArtist(page.request, { verified: true, onboarded: true });
  await signInByApi(page.request, artist);
  await page.goto("/sign-in");
  await expect(page).toHaveURL("/");
  await page.goto("/sign-up");
  await expect(page).toHaveURL("/");
  await page.goto("/sign-in?next=/beats");
  await expect(page).toHaveURL("/beats");
});
