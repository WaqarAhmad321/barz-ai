import { expect, test } from "@playwright/test";
import { authAvailable, createArtist, signInThroughPage, WAITS_ON_AUTH } from "./support/stack.js";

test("E2E-UI-04 a session ended elsewhere returns the artist to the same page", async ({
  page,
  browser,
  request,
}) => {
  test.skip(!(await authAvailable(request)), WAITS_ON_AUTH);
  const artist = await createArtist(request, { verified: true, onboarded: true });
  await page.goto("/sign-in?next=/beats");
  await signInThroughPage(page, artist);
  await expect(page).toHaveURL("/beats");

  const elsewhere = await browser.newContext();
  await elsewhere.request.post("/api/v1/auth/sessions", { data: artist });
  await elsewhere.request.delete("/api/v1/auth/sessions");
  await elsewhere.close();

  await page.reload();
  await expect(page).toHaveURL(/\/sign-in\?next=%2Fbeats/);
  await signInThroughPage(page, artist);
  await expect(page).toHaveURL("/beats");
});
