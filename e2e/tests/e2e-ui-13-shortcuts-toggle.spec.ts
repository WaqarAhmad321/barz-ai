import { expect, test } from "@playwright/test";
import { authAvailable, createArtist, signInByApi, WAITS_ON_AUTH } from "./support/stack.js";

test("E2E-UI-13 single-key shortcuts can be turned off while Ctrl shortcuts keep working", async ({
  page,
  request,
}) => {
  test.skip(!(await authAvailable(request)), WAITS_ON_AUTH);
  const artist = await createArtist(page.request, { verified: true, onboarded: true });
  await signInByApi(page.request, artist);

  await page.goto("/settings/appearance");
  await page.getByRole("switch", { name: "Single-key shortcuts" }).click();
  await expect(page.getByRole("switch", { name: "Single-key shortcuts" })).not.toBeChecked();

  await page.goto("/");
  await page.locator("body").click();
  await page.keyboard.press("n");
  await page.keyboard.press("?");
  await expect(page.getByRole("dialog")).toHaveCount(0);

  await page.goto("/songs/65f1c0ffee0123456789abcd/write");
  await page.locator("body").click();
  await page.keyboard.press("ControlOrMeta+2");
  await expect(page).toHaveURL("/songs/65f1c0ffee0123456789abcd/record");
});
