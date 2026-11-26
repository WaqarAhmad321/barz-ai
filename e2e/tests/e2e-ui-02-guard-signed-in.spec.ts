import { expect, test } from "@playwright/test";
import { openArtistSession } from "./support/session.js";

test("E2E-UI-02 guest pages send a signed-in artist on", async ({ page, context, request }) => {
  const session = await openArtistSession(context, request);
  await session.signIn();
  await page.goto("/sign-in");
  await expect(page).toHaveURL("/");
  await page.goto("/sign-up");
  await expect(page).toHaveURL("/");
  await page.goto("/sign-in?next=/beats");
  await expect(page).toHaveURL("/beats");
});
