import { expect, test } from "@playwright/test";
import { openArtistSession } from "./support/session.js";

test("E2E-UI-13 single-key shortcuts can be turned off while Ctrl shortcuts keep working", async ({
  page,
  context,
  request,
}) => {
  const session = await openArtistSession(context, request);
  await session.signIn();

  await page.goto("/settings/appearance");
  await page.getByRole("switch", { name: "Single-key shortcuts" }).click();
  await expect(page.getByRole("switch", { name: "Single-key shortcuts" })).not.toBeChecked();

  await page.goto("/");
  await expect(page.getByRole("heading", { level: 1 })).toBeVisible();
  await page.locator("body").click();
  await page.keyboard.press("n");
  await page.keyboard.press("?");
  await expect(page.getByRole("dialog")).toHaveCount(0);

  await page.goto("/songs/65f1c0ffee0123456789abcd/write");
  await expect(page.getByRole("navigation", { name: "Song" })).toBeVisible();
  await page.locator("body").click();
  await page.keyboard.press("ControlOrMeta+3");
  await expect(page).toHaveURL("/songs/65f1c0ffee0123456789abcd/record");
});
