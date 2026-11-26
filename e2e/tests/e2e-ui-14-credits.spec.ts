import { AxeBuilder } from "@axe-core/playwright";
import { expect, test } from "@playwright/test";

const SOURCES = [
  ["CMU Pronouncing Dictionary", "BSD-2-Clause"],
  ["FrequencyWords en_50k", "CC BY-SA 4.0"],
  ["Dakshina", "CC BY-SA 4.0"],
  ["RUWV-NSR", "CC BY 4.0"],
  ["UCI Roman Urdu Data Set", "CC BY 4.0"],
  ["BARZ AI Roman Urdu lexicon", "CC BY-SA 4.0"],
] as const;

test("E2E-UI-14 credits list every data source signed out", async ({ page }) => {
  await page.goto("/credits");
  await expect(page.getByRole("heading", { level: 1, name: "Credits" })).toBeVisible();
  await expect(page).toHaveTitle("Credits · BARZ AI");

  for (const [title, licence] of SOURCES) {
    const entry = page
      .locator("article")
      .filter({ has: page.getByRole("heading", { name: title, exact: true }) });
    await expect(entry.getByRole("link", { name: new RegExp(`^${licence}`) })).toHaveAttribute(
      "rel",
      "noopener noreferrer",
    );
  }
  await expect(
    page.getByText("Copyright (C) 1993-2015 Carnegie Mellon University. All rights reserved."),
  ).toBeVisible();

  const { violations } = await new AxeBuilder({ page }).analyze();
  expect(
    violations.filter((violation) => ["serious", "critical"].includes(violation.impact ?? "")),
  ).toEqual([]);
});
