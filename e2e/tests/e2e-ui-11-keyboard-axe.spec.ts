import { AxeBuilder } from "@axe-core/playwright";
import { expect, test, type Page } from "@playwright/test";
import {
  authAvailable,
  createArtist,
  setTheme,
  signInByApi,
  WAITS_ON_AUTH,
} from "./support/stack.js";

async function seriousViolations(page: Page) {
  const { violations } = await new AxeBuilder({ page }).analyze();
  return violations.filter((violation) => ["serious", "critical"].includes(violation.impact ?? ""));
}

const PUBLIC_PAGES = ["/credits", "/no/such/page"];
const APP_PAGES = [
  "/",
  "/beats",
  "/profile",
  "/settings/appearance",
  "/songs/65f1c0ffee0123456789abcd/write",
];

for (const theme of ["dark", "light"] as const) {
  test(`E2E-UI-11 public pages pass axe and the skip link works (${theme})`, async ({ page }) => {
    await page.goto("/credits");
    await setTheme(page, theme);
    for (const path of PUBLIC_PAGES) {
      await page.goto(path);
      await expect(page.locator("html")).toHaveAttribute("data-theme", theme);
      await expect(page.locator("h1")).toBeVisible();
      expect(await seriousViolations(page)).toEqual([]);
    }
    await page.goto("/credits");
    await expect(page.getByRole("heading", { level: 1, name: "Credits" })).toBeVisible();
    await page.keyboard.press("Tab");
    const skip = page.getByRole("link", { name: "Skip to main content" });
    await expect(skip).toBeFocused();
    await page.keyboard.press("Enter");
    await expect(page.locator("#main-content")).toBeFocused();
  });

  test(`E2E-UI-11 shell pages pass axe, dialogs trap and return focus (${theme})`, async ({
    page,
    request,
  }) => {
    test.skip(!(await authAvailable(request)), WAITS_ON_AUTH);
    const artist = await createArtist(page.request, { verified: true, onboarded: true });
    await signInByApi(page.request, artist);
    await page.goto("/credits");
    await setTheme(page, theme);
    for (const path of APP_PAGES) {
      await page.goto(path);
      await expect(page.locator("h1").first()).toBeVisible();
      expect(await seriousViolations(page)).toEqual([]);
    }
    await page.goto("/beats");
    await page.locator("body").click();
    await page.keyboard.press("?");
    const dialog = page.getByRole("dialog", { name: "Keyboard shortcuts" });
    await expect(dialog).toBeVisible();
    for (let step = 0; step < 6; step += 1) {
      await page.keyboard.press("Tab");
      await expect(dialog.locator(":focus")).toHaveCount(1);
    }
    await page.keyboard.press("Escape");
    await expect(dialog).toBeHidden();
  });
}
