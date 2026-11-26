import { expect, test } from "@playwright/test";
import { openArtistSession } from "./support/session.js";
import { saveProfileFromApp } from "./support/stack.js";

const SESSION_ENDED_TOAST = "Your session ended. Sign in again.";

test("E2E-UI-04 a session ended elsewhere returns the artist to the same page", async ({
  page,
  context,
  request,
}) => {
  const session = await openArtistSession(context, request);
  await session.signIn();
  await page.goto("/beats");
  await expect(page.getByRole("heading", { level: 1, name: "Beats" })).toBeVisible();

  await session.endEverywhere();
  await saveProfileFromApp(page);
  await expect(page.getByText(SESSION_ENDED_TOAST)).toBeVisible();
  await expect(page).toHaveURL("/sign-in?next=%2Fbeats");
  await session.signInThroughPage(page);
  await expect(page).toHaveURL("/beats");
});
