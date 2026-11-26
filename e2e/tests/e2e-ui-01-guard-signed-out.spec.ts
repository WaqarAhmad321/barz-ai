import { expect, test } from "@playwright/test";
import { authAvailable, createArtist, signInThroughPage, WAITS_ON_AUTH } from "./support/stack.js";

test("E2E-UI-01 a deep link signed out goes through sign-in and back", async ({
  page,
  request,
}) => {
  test.skip(!(await authAvailable(request)), WAITS_ON_AUTH);
  const artist = await createArtist(request, { verified: true, onboarded: true });
  await page.goto("/songs/65f1c0ffee0123456789abcd/history?x=1");
  await expect(page).toHaveURL(
    "/sign-in?next=%2Fsongs%2F65f1c0ffee0123456789abcd%2Fhistory%3Fx%3D1",
  );
  await signInThroughPage(page, artist);
  await expect(page).toHaveURL("/songs/65f1c0ffee0123456789abcd/history?x=1");
});
