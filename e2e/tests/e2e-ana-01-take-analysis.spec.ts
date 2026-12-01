import { expect, test } from "@playwright/test";
import { voiceLike } from "./support/audio-files.js";
import { openArtistSession } from "./support/session.js";
import { analysedTake, readyBeat, saveLyrics, songWithBeat } from "./support/takes.js";

const LYRICS = ["Raaste mushkil the par main ruka nahin", "Haar ke baad hi jeet ka maza hai"];

test("E2E-ANA-01 a take's delivery map, bar drawer, list view, metric cards and feedback", async ({
  page,
  context,
  request,
}) => {
  test.setTimeout(300_000);
  const session = await openArtistSession(context, request);
  await session.signIn();
  const beatId = await readyBeat(context.request);
  const songId = await songWithBeat(context.request, beatId);
  await saveLyrics(context.request, songId, LYRICS);
  const takeId = await analysedTake(context.request, songId, beatId, voiceLike(8));

  await page.goto(`/songs/${songId}/record/takes/${takeId}`);
  await page.getByRole("link", { name: "Analysis" }).click();
  await expect(page.getByRole("heading", { name: "Delivery" })).toBeVisible();
  const map = page.getByRole("list", { name: "Delivery map" });
  const rows = map.getByRole("button");
  await expect(rows.first()).toBeVisible();
  await expect(rows.first()).toHaveAccessibleName(/^Bar \d+: /u);

  await rows.first().focus();
  if ((await rows.count()) > 1) {
    await page.keyboard.press("ArrowDown");
    await expect(rows.nth(1)).toBeFocused();
  }
  await page.keyboard.press("Enter");
  const drawer = page.getByRole("dialog");
  await expect(drawer.getByRole("heading", { name: /^Bar \d+/u })).toBeVisible();
  await expect(drawer.getByText("Syllables written / delivered")).toBeVisible();
  await expect(drawer.getByRole("button", { name: "Play bar" })).toBeVisible();
  await page.keyboard.press("Escape");
  await expect(drawer).toBeHidden();

  await page.getByRole("radio", { name: "List" }).click();
  await expect(page.getByRole("table", { name: "Delivery by bar" })).toBeVisible();

  const timing = page.getByRole("region", { name: "Metrics" });
  await expect(timing.getByText("Recording quality")).toBeVisible();
  await timing.getByText("Limits").first().click();
  await expect(timing.getByText(/uncalibrated latency shifts it/u)).toBeVisible();

  const feedback = page.getByRole("region", { name: "Feedback" });
  await feedback.getByRole("button", { name: "Get feedback" }).click();
  await expect(feedback.getByText(/not a judgement of your art/u)).toBeVisible({ timeout: 30_000 });
  await expect(feedback.getByRole("button", { name: "Regenerate" })).toBeEnabled();
});
