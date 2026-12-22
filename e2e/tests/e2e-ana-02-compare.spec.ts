import { expect, test } from "@playwright/test";
import { voiceLike } from "./support/audio-files.js";
import { openArtistSession } from "./support/session.js";
import { analysedTake, readyBeat, saveLyrics, songWithBeat } from "./support/takes.js";

test("E2E-ANA-02 compare the delivery of two takes and play a bar from each", async ({
  page,
  context,
  request,
}) => {
  test.setTimeout(360_000);
  const session = await openArtistSession(context, request);
  await session.signIn();
  const beatId = await readyBeat(context.request);
  const songId = await songWithBeat(context.request, beatId);
  await saveLyrics(context.request, songId, ["Raaste mushkil the par main ruka nahin"]);
  await analysedTake(context.request, songId, beatId, voiceLike(8));
  await analysedTake(context.request, songId, beatId, voiceLike(9));

  await page.goto(`/songs/${songId}/record`);
  await page.getByRole("button", { name: "Compare takes" }).click();
  await page.getByLabel("Select Take 1 to compare").check();
  await page.getByLabel("Select Take 2 to compare").check();
  await page.getByRole("link", { name: "Compare delivery" }).click();
  await expect(page.getByRole("heading", { name: "Compare delivery" })).toBeVisible();
  await expect(page.getByRole("heading", { name: "What stands out" })).toBeVisible();
  const overall = page.getByRole("table", { name: "Overall numbers of both takes" });
  await expect(overall.getByRole("rowheader", { name: "Tightness" })).toBeVisible();

  const byBar = page.getByRole("region", { name: "By bar" });
  const playA = byBar.getByRole("button", { name: /^Play .+ from Take 1$/u }).first();
  await expect(playA).toBeEnabled({ timeout: 30_000 });
  await playA.click();
  await expect(byBar.getByRole("button", { name: "Pause" })).toBeVisible();
  await byBar
    .getByRole("button", { name: /^Play .+ from Take 2$/u })
    .first()
    .click();
  await expect(byBar.getByRole("button", { name: "Pause" })).toBeVisible();
  await byBar.getByRole("button", { name: "Pause" }).click();
  await expect(byBar.getByRole("button", { name: "Pause" })).toBeHidden();
});
