import { expect, test } from "@playwright/test";
import { bar, signedInWithSong, waitForSaved } from "./support/songs.js";

test("E2E-AI-02 a verse runs through the writer loop and the winner goes into the song", async ({
  page,
  context,
  request,
}) => {
  test.setTimeout(60_000);
  await page.setViewportSize({ width: 1440, height: 900 });
  await signedInWithSong(page, context, request);
  await page.getByRole("button", { name: "Co-writer", exact: true }).click();
  await expect(page.getByText("of today's AI left")).toBeVisible();

  await page
    .getByRole("toolbar", { name: "Co-writer tools" })
    .getByRole("button", { name: "Verse" })
    .click();
  const form = page.getByRole("form", { name: "Verse options" });
  await form.getByLabel("Anything to add? (optional)").fill("[[slow]]");
  await form.getByRole("button", { name: "Run" }).click();

  const progress = page.getByRole("region", { name: "Verse progress" });
  await expect(progress).toBeVisible();
  const stage = (name: string) => progress.getByRole("listitem").filter({ hasText: name });
  await expect(stage("Planning rhymes")).toHaveAttribute("data-status", "active");
  await expect(stage("Writing drafts")).toHaveAttribute("data-status", "active");
  await expect(stage("Planning rhymes")).toHaveAttribute("data-status", "complete");
  await expect(progress.getByRole("button", { name: "Stop" })).toBeVisible();
  await expect(stage("Judging")).toHaveAttribute("data-status", "active");

  const tray = page.getByRole("dialog", { name: "Verse suggestion" });
  await expect(tray).toBeVisible({ timeout: 20_000 });
  await expect(tray.getByText("Winner")).toBeVisible();
  await tray.getByRole("button", { name: /^2 more drafts$/u }).click();
  await expect(tray.getByRole("list", { name: "More drafts" }).getByRole("button")).toHaveCount(2);

  await tray.getByRole("button", { name: "Why this won" }).click();
  await expect(tray.getByRole("region", { name: "Draft scores" })).toBeVisible();
  await expect(tray.getByText("Angle", { exact: true })).toBeVisible();

  await tray.getByRole("button", { name: "Accept", exact: true }).click();
  await expect(tray).toBeHidden();
  await expect(bar(page, 1)).toHaveValue(/Stub/u);
  await waitForSaved(page);

  await page.reload();
  await expect(bar(page, 1)).toHaveValue(/Stub/u);
  await page.getByRole("tab", { name: "Suggestions" }).click();
  await expect(
    page.getByRole("article", { name: "Verse suggestion" }).getByText("Accepted", { exact: true }),
  ).toBeVisible();
});

test("E2E-AI-02 stopping a verse run leaves the song untouched", async ({
  page,
  context,
  request,
}) => {
  await page.setViewportSize({ width: 390, height: 844 });
  await signedInWithSong(page, context, request);
  // On a phone the toolbar button shows only its icon.
  await page.locator("button:has(svg.lucide-sparkles)").click();
  await page
    .getByRole("toolbar", { name: "Co-writer tools" })
    .getByRole("button", { name: "Hook" })
    .click();
  const form = page.getByRole("form", { name: "Hook options" });
  await form.getByLabel("Anything to add? (optional)").fill("[[slow]]");
  await form.getByRole("button", { name: "Run" }).click();
  const progress = page.getByRole("region", { name: "Hook progress" });
  await progress.getByRole("button", { name: "Stop" }).click();
  await expect(form.getByText("Stopped. Nothing was added to your song.")).toBeVisible();
  await expect(form.getByRole("button", { name: "Run" })).toBeEnabled();
  await expect(page.getByRole("dialog", { name: "Hook suggestion" })).toBeHidden();
});
