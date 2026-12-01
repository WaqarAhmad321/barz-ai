import { expect, test } from "@playwright/test";
import { gradientPng } from "./support/images.js";
import { createArtist, signInThroughPage } from "./support/stack.js";

const AVATAR_SIZE = 256;

test("E2E-PROF-01 onboarding with a picture, then edit the profile and reload", async ({
  page,
  request,
}) => {
  const artist = await createArtist(request, { verified: true, onboarded: false });
  await page.goto("/sign-in");
  await signInThroughPage(page, artist);
  await expect(page).toHaveURL("/onboarding");

  await page.getByLabel("Artist name").fill("Raat Ka Raja");
  await page.getByRole("button", { name: "Continue" }).click();

  await expect(page.getByRole("button", { name: /Roman Urdu/ })).toHaveAttribute(
    "aria-pressed",
    "true",
  );
  await page.getByRole("button", { name: "Punjabi", exact: true }).click();
  await page.getByRole("button", { name: "Trap", exact: true }).click();
  await page.getByLabel("Add your own genre").fill("qawwali trap");
  await page
    .getByRole("group", { name: "Genres" })
    .getByRole("button", { name: "Add", exact: true })
    .click();
  await page.getByRole("button", { name: "Continue" }).click();

  await page.locator('input[type="file"]').setInputFiles({
    name: "face.png",
    mimeType: "image/png",
    buffer: gradientPng(AVATAR_SIZE),
  });
  await expect(page.locator('[data-slot="avatar-image"]').first()).toHaveAttribute(
    "src",
    /\/api\/v1\/files\//,
  );
  await page.getByLabel("Bio").fill("Karachi nights, Lahore beats.");
  await page.getByRole("button", { name: "Finish" }).click();
  await expect(page).toHaveURL("/");

  const menu = page.getByRole("button", { name: /Raat Ka Raja\s*, account menu/ });
  await expect(menu).toBeVisible();
  await expect(menu.locator('[data-slot="avatar-image"]')).toHaveAttribute(
    "src",
    /\/api\/v1\/files\//,
  );

  await page.goto("/profile");
  await expect(page.getByLabel("Artist name")).toHaveValue("Raat Ka Raja");
  await expect(page.getByLabel("Bio")).toHaveValue("Karachi nights, Lahore beats.");
  await expect(page.getByRole("button", { name: "Save changes" })).toBeDisabled();

  await page.getByLabel("Artist name").fill("Raat Ka Badshah");
  await page.getByLabel("Bio").fill("Updated bio.");
  await page.getByRole("button", { name: "Drill", exact: true }).click();
  await page.getByRole("button", { name: "Save changes" }).click();
  await expect(page.getByText("Profile saved")).toBeVisible();

  await page.reload();
  await expect(page.getByLabel("Artist name")).toHaveValue("Raat Ka Badshah");
  await expect(page.getByLabel("Bio")).toHaveValue("Updated bio.");
  await expect(page.getByRole("button", { name: "Drill", exact: true })).toHaveAttribute(
    "aria-pressed",
    "true",
  );
  await expect(page.getByRole("button", { name: "Trap", exact: true })).toHaveAttribute(
    "aria-pressed",
    "true",
  );
  await expect(page.getByRole("button", { name: "Punjabi", exact: true })).toHaveAttribute(
    "aria-pressed",
    "true",
  );
  await expect(page.getByText("qawwali trap")).toBeVisible();
});
