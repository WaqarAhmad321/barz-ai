import { expect, test } from "@playwright/test";
import {
  authAvailable,
  createArtist,
  signInThroughPage,
  storedKeys,
  WAITS_ON_AUTH,
} from "./support/stack.js";

test("E2E-UI-05 signing out clears this device and every tab", async ({
  page,
  context,
  request,
}) => {
  test.skip(!(await authAvailable(request)), WAITS_ON_AUTH);
  const artist = await createArtist(request, { verified: true, onboarded: true });
  await page.goto("/sign-in?next=/beats");
  await signInThroughPage(page, artist);
  await expect(page).toHaveURL("/beats");
  const me: unknown = await (await page.request.get("/api/v1/me")).json();
  const userId = typeof me === "object" && me !== null && "id" in me ? String(me.id) : "";
  await page.evaluate(
    `window.localStorage.setItem(${JSON.stringify(`barz:draft:${userId}:65f1c0ffee0123456789abcd`)}, "{}")`,
  );

  const otherTab = await context.newPage();
  await otherTab.goto("/beats");

  await page
    .getByRole("button", { name: /Account menu/ })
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
  await expect(page).toHaveURL(/\/sign-in/);
});
