import { expect, test } from "@playwright/test";
import { openArtistSession } from "./support/session.js";
import { hasNoHorizontalScroll } from "./support/stack.js";

test.use({ viewport: { width: 375, height: 812 }, hasTouch: true });

test("E2E-UI-12 public pages fit a phone", async ({ page }) => {
  for (const path of ["/credits", "/no/such/page", "/sign-in"]) {
    await page.goto(path);
    await expect(page.locator("h1").first()).toBeVisible();
    expect(await hasNoHorizontalScroll(page)).toBe(true);
  }
});

test("E2E-UI-12 the app uses the bottom bar and the studio its own rail", async ({
  page,
  context,
  request,
}) => {
  const session = await openArtistSession(context, request);
  await session.signIn();
  for (const path of ["/", "/beats", "/profile", "/settings/appearance"]) {
    await page.goto(path);
    await expect(page.getByRole("navigation", { name: "Main" })).toBeVisible();
    await expect(page.getByRole("button", { name: "New song" })).toBeVisible();
    expect(await hasNoHorizontalScroll(page)).toBe(true);
  }
  await page.goto("/songs/65f1c0ffee0123456789abcd/write");
  await expect(page.getByRole("navigation", { name: "Song" })).toBeVisible();
  await expect(page.getByRole("navigation", { name: "Main" })).toBeHidden();
  expect(await hasNoHorizontalScroll(page)).toBe(true);
});
