import { expect, test } from "@playwright/test";
import { authAvailable, createArtist, signInByApi, WAITS_ON_AUTH } from "./support/stack.js";

test("E2E-UI-03 unverified and not-onboarded artists land where they must", async ({
  page,
  request,
}) => {
  test.skip(!(await authAvailable(request)), WAITS_ON_AUTH);
  const unverified = await createArtist(page.request, { verified: false, onboarded: false });
  await signInByApi(page.request, unverified);
  for (const path of ["/", "/beats", "/settings/appearance", "/onboarding"]) {
    await page.goto(path);
    await expect(page).toHaveURL("/verify-email");
  }
  await page.request.delete("/api/v1/auth/sessions/current");

  const fresh = await createArtist(page.request, { verified: true, onboarded: false });
  await signInByApi(page.request, fresh);
  await page.goto("/beats");
  await expect(page).toHaveURL("/onboarding");
  await page.request.patch("/api/v1/me/profile", { data: { artist_name: "Raat Ka Raja" } });
  await page.goto("/onboarding");
  await expect(page).toHaveURL("/");
});
