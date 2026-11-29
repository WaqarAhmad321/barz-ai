import { AxeBuilder } from "@axe-core/playwright";
import { expect, test } from "@playwright/test";

test("the API is healthy and the public credits page loads", async ({ page, request }) => {
  const health = await request.get("/api/v1/health");
  expect(health.ok()).toBe(true);

  await page.goto("/credits");
  await expect(page.getByRole("heading", { level: 1, name: "Credits" })).toBeVisible();

  const accessibility = await new AxeBuilder({ page }).analyze();
  expect(accessibility.violations).toEqual([]);
});
