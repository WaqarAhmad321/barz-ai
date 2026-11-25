import { AxeBuilder } from "@axe-core/playwright";
import { expect, test } from "@playwright/test";

test("the studio loads and shows the API as healthy", async ({ page }) => {
  await page.goto("/");
  await expect(page.getByRole("heading", { name: "Studio" })).toBeVisible();
  await expect(page.getByText("API is healthy")).toBeVisible();

  const accessibility = await new AxeBuilder({ page }).analyze();
  expect(accessibility.violations).toEqual([]);
});
