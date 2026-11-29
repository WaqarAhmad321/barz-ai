import { existsSync, readFileSync } from "node:fs";
import path from "node:path";
import { AxeBuilder } from "@axe-core/playwright";
import { expect, test } from "@playwright/test";

const NOTICE_FILE = path.resolve(import.meta.dirname, "..", "..", "shared", "data", "NOTICE.md");
const WAITS_ON_NOTICE = "waits on the lyric engine's shared/data/NOTICE.md";

const SOURCES = [
  [/^CMU Pronouncing Dictionary/, "BSD-2-Clause"],
  [/^FrequencyWords .*en_50k/, "CC BY-SA 4.0"],
  [/^Dakshina dataset/, "CC BY-SA 4.0"],
  [/^Roman Urdu Word Variations .*\(RUWV-NSR\)/, "CC BY 4.0"],
  [/^Roman Urdu Data Set, Zareen Sharf, UCI/, "CC BY 4.0"],
  [/^BARZ AI Roman Urdu lexicon/, "CC BY-SA 4.0"],
] as const;

function cmuNotice(markdown: string): string {
  const fenced = /## CMU Pronouncing Dictionary notice\s*\n```[^\n]*\n([\s\S]*?)\n```/.exec(
    markdown,
  );
  return fenced?.[1] ?? "";
}

test("E2E-UI-14 credits list every data source signed out", async ({ page }) => {
  test.skip(!existsSync(NOTICE_FILE), WAITS_ON_NOTICE);
  await page.goto("/credits");
  await expect(page.getByRole("heading", { level: 1, name: "Credits" })).toBeVisible();
  await expect(page).toHaveTitle("Credits · BARZ AI");

  const sourcesTable = page
    .getByRole("table")
    .filter({ has: page.getByRole("columnheader", { name: "Source", exact: true }) });
  await expect(sourcesTable).toHaveCount(1);
  for (const [source, licence] of SOURCES) {
    const row = sourcesTable
      .getByRole("row")
      .filter({ has: page.getByRole("cell", { name: source }) });
    await expect(row).toHaveCount(1);
    await expect(row.getByRole("cell").nth(1)).toContainText(licence);
  }
  const sourceLink = sourcesTable.getByRole("link", { name: /github\.com\/cmusphinx\/cmudict/ });
  await expect(sourceLink).toHaveAttribute("href", "https://github.com/cmusphinx/cmudict");
  await expect(sourceLink).toHaveAttribute("rel", "noopener noreferrer");

  const notice = cmuNotice(readFileSync(NOTICE_FILE, "utf8"));
  expect(notice).toContain("Carnegie Mellon University");
  expect(await page.locator("pre").first().textContent()).toBe(notice);
  await expect(page.getByText("**")).toHaveCount(0);
  await expect(page.getByText("|---|")).toHaveCount(0);

  const { violations } = await new AxeBuilder({ page }).analyze();
  expect(
    violations.filter((violation) => ["serious", "critical"].includes(violation.impact ?? "")),
  ).toEqual([]);
});
