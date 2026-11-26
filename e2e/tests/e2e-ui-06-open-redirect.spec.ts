import { expect, test } from "@playwright/test";
import { authAvailable, createArtist, signInThroughPage, WAITS_ON_AUTH } from "./support/stack.js";

for (const next of ["//evil.example", "https://evil.example", "/\\evil.example"]) {
  test(`E2E-UI-06 next=${next} lands on the studio`, async ({ page, request }) => {
    test.skip(!(await authAvailable(request)), WAITS_ON_AUTH);
    const artist = await createArtist(request, { verified: true, onboarded: true });
    await page.goto(`/sign-in?next=${encodeURIComponent(next)}`);
    await signInThroughPage(page, artist);
    await expect(page).toHaveURL("/");
  });
}
