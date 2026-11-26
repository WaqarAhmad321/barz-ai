import { expect, test } from "@playwright/test";
import { openArtistSession } from "./support/session.js";

test("E2E-UI-03 unverified and not-onboarded artists land where they must", async ({
  browser,
  request,
}) => {
  const unverifiedContext = await browser.newContext();
  const unverified = await openArtistSession(unverifiedContext, request, {
    verified: false,
    onboarded: false,
  });
  await unverified.signIn();
  const unverifiedPage = await unverifiedContext.newPage();
  for (const path of ["/", "/beats", "/settings/appearance", "/onboarding"]) {
    await unverifiedPage.goto(path);
    await expect(unverifiedPage).toHaveURL("/verify-email");
  }
  await unverifiedContext.close();

  const freshContext = await browser.newContext();
  const fresh = await openArtistSession(freshContext, request, {
    verified: true,
    onboarded: false,
  });
  await fresh.signIn();
  const freshPage = await freshContext.newPage();
  await freshPage.goto("/beats");
  await expect(freshPage).toHaveURL("/onboarding");
  await fresh.completeOnboarding();
  await freshPage.goto("/onboarding");
  await expect(freshPage).toHaveURL("/");
  await freshContext.close();
});
