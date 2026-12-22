import { expect, test, type Page } from "@playwright/test";
import { voiceLike } from "./support/audio-files.js";
import { openArtistSession } from "./support/session.js";
import { analysedTake, readyBeat, songWithBeat } from "./support/takes.js";

const CHAIN_STAGE_COUNT = 18;
const PRESET_NAME = "Comp first with rider";

function mixSaved(page: Page) {
  return page.waitForResponse(
    (response) => response.request().method() === "PATCH" && response.url().includes("/mix"),
  );
}

test("E2E-MIX-04 vocal tools: rider on, effect order, a saved preset and live sound", async ({
  page,
  context,
  request,
}) => {
  test.setTimeout(300_000);
  const session = await openArtistSession(context, request);
  await session.signIn();
  const beatId = await readyBeat(context.request);
  const songId = await songWithBeat(context.request, beatId);
  await analysedTake(context.request, songId, beatId, voiceLike(8));

  await page.goto(`/songs/${songId}/mix`);
  await page.getByRole("button", { name: "Mix this song" }).click();
  const titles = page.getByRole("list", { name: "Vocal chain" }).getByRole("heading", { level: 3 });
  await expect(titles).toHaveCount(CHAIN_STAGE_COUNT, { timeout: 30_000 });

  const rider = page.getByRole("region", { name: "Vocal rider", exact: true });
  await expect(rider).toHaveAttribute("data-state", "bypassed");
  let saved = mixSaved(page);
  await rider.getByRole("switch", { name: "Vocal rider on" }).click();
  await saved;
  saved = mixSaved(page);
  await page.getByRole("button", { name: "Move Compressor earlier" }).click();
  await saved;

  await page.reload();
  await expect(titles).toHaveCount(CHAIN_STAGE_COUNT, { timeout: 30_000 });
  await expect(rider).toHaveAttribute("data-state", "on");
  const order = await titles.allTextContents();
  expect(order.indexOf("Compressor")).toBeLessThan(order.indexOf("Parametric EQ"));
  const resetOrder = page.getByRole("button", { name: "Reset effect order" });
  await expect(resetOrder).toBeVisible();

  await page.getByLabel("Preset name").fill(PRESET_NAME);
  await page.getByRole("button", { name: "Save this track's sound" }).click();
  const presets = page.getByRole("list", { name: "Saved presets" });
  await expect(presets.getByText(PRESET_NAME)).toBeVisible();

  saved = mixSaved(page);
  await resetOrder.click();
  await saved;
  await expect(resetOrder).toHaveCount(0);
  await page.getByRole("button", { name: `Apply ${PRESET_NAME}` }).click();
  await expect(resetOrder).toBeVisible({ timeout: 15_000 });
  await page.getByRole("button", { name: `Delete ${PRESET_NAME}` }).click();
  await expect(presets).toHaveCount(0);

  // The live mix says what it leaves to the final render, and plays.
  const player = page.getByRole("region", { name: "Player" });
  await expect(player.getByText(/^Not heard live: .*Vocal rider/u)).toBeVisible();
  await player.getByRole("button", { name: "Play", exact: true }).click();
  await expect(player.getByText("Playing: Mixed")).toBeVisible({ timeout: 60_000 });
  await player.getByRole("button", { name: "Pause", exact: true }).click();
  await expect(player.getByText("Mixed is ready to play")).toBeVisible();
});
