import { expect, test } from "@playwright/test";
import { openArtistSession } from "./support/session.js";
import { authAvailable, createArtist, signInThroughPage, WAITS_ON_AUTH } from "./support/stack.js";

const OFF_SITE_NEXT = [
  "//evil.example",
  "https://evil.example",
  "/\\evil.example",
  "/..//evil.example/",
  "/%2e%2e//evil.example/",
  "/.//evil.example/",
  "/../\\evil.example/",
  "/%5C%5Cevil.example/",
  "/..//%5Cevil.example/",
];

for (const next of OFF_SITE_NEXT) {
  test(`E2E-UI-06 a signed-in artist sent to next=${next} stays on the studio`, async ({
    page,
    context,
    request,
  }) => {
    await context.route("**/evil.example/**", (route) =>
      route.fulfill({ body: "off site", contentType: "text/plain" }),
    );
    const session = await openArtistSession(context, request);
    await session.signIn();
    await page.goto(`/sign-in?next=${encodeURIComponent(next)}`);
    await expect(page).toHaveURL("/");
    await expect(page.locator("h1")).toBeVisible();
    expect(new URL(page.url()).host).toBe("localhost:5173");
  });
}

for (const next of [
  "//evil.example",
  "https://evil.example",
  "/\\evil.example",
  "/..//evil.example",
]) {
  test(`E2E-UI-06 signing in with next=${next} lands on the studio`, async ({ page, request }) => {
    test.skip(!(await authAvailable(request)), WAITS_ON_AUTH);
    const artist = await createArtist(request, { verified: true, onboarded: true });
    await page.goto(`/sign-in?next=${encodeURIComponent(next)}`);
    await signInThroughPage(page, artist);
    await expect(page).toHaveURL("/");
  });
}
