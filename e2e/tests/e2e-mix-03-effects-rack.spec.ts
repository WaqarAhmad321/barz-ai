import { expect, test } from "@playwright/test";
import { voiceLike } from "./support/audio-files.js";
import { openArtistSession } from "./support/session.js";
import { analysedTake, readyBeat, songWithBeat } from "./support/takes.js";

const CHAIN_STAGE_COUNT = 18;

test("E2E-MIX-03 effects rack: switch the de-esser off, raise the compressor threshold, both persist", async ({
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
  const chain = page.getByRole("list", { name: "Vocal chain" });
  const titles = chain.getByRole("heading", { level: 3 });
  await expect(titles).toHaveCount(CHAIN_STAGE_COUNT, { timeout: 30_000 });
  await expect(titles.first()).toHaveText("Input level");
  await expect(titles.last()).toHaveText("Limiter");

  const deEsser = page.getByRole("region", { name: "De-esser", exact: true });
  const deEsserSwitch = deEsser.getByRole("switch", { name: "De-esser on" });
  await expect(deEsserSwitch).toBeChecked();
  await deEsserSwitch.click();
  await expect(deEsser).toHaveAttribute("data-state", "bypassed");

  const compressor = page.getByRole("region", { name: "Compressor", exact: true });
  const threshold = compressor.getByRole("slider", { name: "Compressor threshold" });
  const before = Number(await threshold.getAttribute("aria-valuenow"));
  await threshold.focus();
  await page.keyboard.press("PageUp");
  const raised = await threshold.getAttribute("aria-valuenow");
  expect(Number(raised)).toBeGreaterThan(before);
  await expect(compressor.getByText("Override")).toBeVisible();
  await expect(page.getByText(/^Saving…$/u)).toHaveCount(0, { timeout: 10_000 });

  await page.reload();
  await expect(titles).toHaveCount(CHAIN_STAGE_COUNT, { timeout: 30_000 });
  await expect(deEsser).toHaveAttribute("data-state", "bypassed");
  await expect(deEsserSwitch).not.toBeChecked();
  await expect(threshold).toHaveAttribute("aria-valuenow", raised ?? "");
  await expect(compressor.getByText("Override")).toBeVisible();

  // The reset puts the value back under auto and the preset.
  await compressor.getByRole("button", { name: "Reset Compressor threshold" }).click();
  await expect(threshold).toHaveAttribute("aria-valuenow", String(before));
});
