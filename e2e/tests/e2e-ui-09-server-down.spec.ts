import { expect, test } from "@playwright/test";
import { openArtistSession } from "./support/session.js";

const API_ROUTE = "**/api/v1/**";
const RETRIES_SETTLE_MS = 15_000;

test("E2E-UI-09 an unreachable API shows a retryable error, never a blank page or a sign-out", async ({
  page,
}) => {
  await page.route(API_ROUTE, (route) => route.abort("connectionrefused"));
  await page.goto("/beats");
  await expect(
    page.getByRole("heading", { level: 1, name: "Can't reach the studio right now." }),
  ).toBeVisible({ timeout: RETRIES_SETTLE_MS });
  await expect(page).toHaveURL("/beats");
  await expect(page.getByRole("button", { name: "Retry" })).toBeEnabled();
});

test("E2E-UI-09 Retry recovers once the API is back", async ({ page, context, request }) => {
  const session = await openArtistSession(context, request);
  await session.signIn();
  await page.route(API_ROUTE, (route) => route.abort("connectionrefused"));
  await page.goto("/beats");
  await expect(page.getByRole("button", { name: "Retry" })).toBeVisible({
    timeout: RETRIES_SETTLE_MS,
  });
  await page.unroute(API_ROUTE);
  await page.getByRole("button", { name: "Retry" }).click();
  await expect(page.getByRole("heading", { level: 1, name: "Beats" })).toBeVisible();
});
