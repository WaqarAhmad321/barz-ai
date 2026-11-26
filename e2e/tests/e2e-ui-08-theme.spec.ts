import { expect, test, type Page } from "@playwright/test";
import { authAvailable, setTheme, WAITS_ON_AUTH } from "./support/stack.js";

async function themeBeforeTheApp(page: Page): Promise<string | null> {
  await page.route(/\/src\/main\.tsx|\/assets\/index-.*\.js/, (route) => route.abort());
  await page.reload();
  const theme = await page.locator("html").getAttribute("data-theme");
  await page.unroute(/\/src\/main\.tsx|\/assets\/index-.*\.js/);
  return theme;
}

test("E2E-UI-08 the first visit is dark and a stored theme is set before the app runs", async ({
  page,
}) => {
  await page.emulateMedia({ colorScheme: "light" });
  await page.goto("/credits");
  await expect(page.locator("html")).toHaveAttribute("data-theme", "dark");
  await expect(page.locator("html")).toHaveClass(/dark/);

  await setTheme(page, "light");
  expect(await themeBeforeTheApp(page)).toBe("light");
  await page.reload();
  await expect(page.locator("html")).toHaveAttribute("data-theme", "light");
  await expect(page.locator('meta[name="theme-color"]')).not.toHaveAttribute("content", "");
});

test("E2E-UI-08 System follows the device", async ({ page }) => {
  await page.goto("/credits");
  await setTheme(page, "system");
  await page.emulateMedia({ colorScheme: "light" });
  await page.reload();
  await expect(page.locator("html")).toHaveAttribute("data-theme", "light");
  await page.emulateMedia({ colorScheme: "dark" });
  await expect(page.locator("html")).toHaveAttribute("data-theme", "dark");
});

test("E2E-UI-08 the theme switch in Settings applies at once", async ({ page, request }) => {
  test.skip(!(await authAvailable(request)), WAITS_ON_AUTH);
  const { createArtist, signInThroughPage } = await import("./support/stack.js");
  const artist = await createArtist(page.request, { verified: true, onboarded: true });
  await page.goto("/sign-in?next=/settings/appearance");
  await signInThroughPage(page, artist);
  await page.getByRole("radio", { name: /Light/ }).check();
  await expect(page.locator("html")).toHaveAttribute("data-theme", "light");
  await page.reload();
  await expect(page.locator("html")).toHaveAttribute("data-theme", "light");
});
