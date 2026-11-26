import { expect, test } from "@playwright/test";
import { openArtistSession } from "./support/session.js";
import { storedKeys } from "./support/stack.js";

test("E2E-UI-05 signing out clears this device and every tab", async ({
  page,
  context,
  request,
}) => {
  const session = await openArtistSession(context, request);
  await session.signIn();
  await page.goto("/beats");
  await expect(page.getByRole("heading", { level: 1 })).toBeVisible();
  await page.goto("/profile");
  await expect(page.getByRole("heading", { level: 1 })).toBeVisible();
  const draftKey = `barz:draft:${await session.userId()}:65f1c0ffee0123456789abcd`;
  await page.evaluate(`window.localStorage.setItem(${JSON.stringify(draftKey)}, "{}")`);

  const otherTab = await context.newPage();
  await otherTab.goto("/beats");
  await expect(otherTab.getByRole("heading", { level: 1 })).toBeVisible();

  await page
    .getByRole("button", { name: /account menu/i })
    .first()
    .click();
  await page.getByRole("menuitem", { name: "Sign out" }).click();
  await expect(page).toHaveURL("/sign-in");
  await expect(otherTab).toHaveURL("/sign-in");
  const keys = await storedKeys(page, "localStorage");
  expect(
    Array.isArray(keys) ? keys.filter((key) => String(key).startsWith("barz:draft:")) : null,
  ).toEqual([]);

  await page.goBack();
  await expect(page).toHaveURL(/\/sign-in\?next=%2Fbeats/);
  await expect(page.getByRole("navigation", { name: "Main" })).toHaveCount(0);
});
