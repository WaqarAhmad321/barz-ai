import { expect, test } from "@playwright/test";
import { openArtistSession } from "./support/session.js";

test("E2E-UI-04 a session ended elsewhere returns the artist to the same page", async ({
  page,
  context,
  request,
}) => {
  const session = await openArtistSession(context, request);
  await session.signIn();
  await page.goto("/beats");
  await expect(page).toHaveURL("/beats");

  await session.endEverywhere();
  await page.reload();
  await expect(page).toHaveURL(/\/sign-in\?next=%2Fbeats/);
  await session.signInThroughPage(page);
  await expect(page).toHaveURL("/beats");
});
