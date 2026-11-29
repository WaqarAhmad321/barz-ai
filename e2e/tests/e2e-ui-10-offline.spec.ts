import { expect, test } from "@playwright/test";

test("E2E-UI-10 going offline shows the banner and coming back says so", async ({
  page,
  context,
}) => {
  await page.goto("/credits");
  await expect(page.getByRole("heading", { level: 1, name: "Credits" })).toBeVisible();

  await context.setOffline(true);
  await expect(
    page.getByText("You're offline. Lyrics you type are kept on this device."),
  ).toBeVisible();

  await context.setOffline(false);
  await expect(page.getByText("You're offline.")).toBeHidden();
  await expect(page.getByText("Back online")).toBeVisible();
});
