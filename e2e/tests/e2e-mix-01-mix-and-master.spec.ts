import { expect, test, type Page } from "@playwright/test";
import { voiceLike } from "./support/audio-files.js";
import { openArtistSession } from "./support/session.js";
import { analysedTake, readyBeat, songWithBeat } from "./support/takes.js";

const RENDER_TIMEOUT_MS = 180_000;

async function waitForRenders(page: Page) {
  const status = page.getByRole("region", { name: "Final render" });
  await expect(
    status.getByText(/Waiting to render|Cleaning|Mixing|Mastering|Rendering/u),
  ).toHaveCount(0, { timeout: RENDER_TIMEOUT_MS });
  await expect(status.getByRole("alert")).toHaveCount(0);
}

test("E2E-MIX-01 mix a song: auto values, style, preview, before and after, render mix, master and export", async ({
  page,
  context,
  request,
}) => {
  test.setTimeout(600_000);
  const session = await openArtistSession(context, request);
  await session.signIn();
  const beatId = await readyBeat(context.request);
  const songId = await songWithBeat(context.request, beatId);
  await analysedTake(context.request, songId, beatId, voiceLike(8));

  await page.goto(`/songs/${songId}/mix`);
  await page.getByRole("button", { name: "Mix this song" }).click();
  const strip = page.getByRole("region", { name: /track$/u }).first();
  await expect(strip).toBeVisible({ timeout: 30_000 });
  await expect(strip.getByRole("slider", { name: "Presence" })).toBeVisible();
  const mainStrip = page.getByRole("region", { name: "Console" }).getByRole("region", {
    name: "Main strip",
  });
  await expect(mainStrip.getByText(/^Auto \(after first mix\) · Trim/u)).toBeVisible();

  await page.getByRole("combobox", { name: "Song style" }).click();
  await page.getByRole("option", { name: "Trap" }).click();

  const playback = page.getByRole("region", { name: "Final render" });
  await playback.getByRole("button", { name: "Preview", exact: true }).click();
  await waitForRenders(page);
  const play = playback.getByRole("button", { name: "Play", exact: true });
  await expect(play).toBeEnabled({ timeout: RENDER_TIMEOUT_MS });
  await expect(playback.getByText(/^Level matched/u)).toBeVisible();
  await play.click();
  await expect(playback.getByRole("button", { name: "Pause" })).toBeVisible();
  await playback.getByRole("radio", { name: "Before" }).click();
  await expect(playback.getByRole("radio", { name: "Before" })).toHaveAttribute(
    "aria-checked",
    "true",
  );
  await playback.getByRole("button", { name: "Pause" }).click();

  await page
    .getByRole("region", { name: "Master section" })
    .getByRole("button", { name: "Render mix" })
    .click();
  await waitForRenders(page);
  await playback.getByRole("button", { name: "Master", exact: true }).click();
  await waitForRenders(page);
  await expect(playback.getByRole("button", { name: "Compare mix and master" })).toBeVisible({
    timeout: RENDER_TIMEOUT_MS,
  });

  await page.getByRole("button", { name: "Export" }).click();
  const dialog = page.getByRole("dialog", { name: "Export" });
  await dialog.getByRole("radio", { name: "WAV 24-bit" }).check();
  await dialog.getByRole("button", { name: "Render and download" }).click();
  const wavLink = dialog.getByRole("link", { name: "Download WAV" });
  await expect(wavLink).toBeVisible({ timeout: RENDER_TIMEOUT_MS });
  const wav = await Promise.all([page.waitForEvent("download"), wavLink.click()]);
  expect(wav[0].suggestedFilename()).toBe("Record me (Master).wav");

  await dialog.getByRole("radio", { name: "MP3 320 kbps" }).check();
  await dialog.getByRole("button", { name: "Render and download" }).click();
  const mp3Link = dialog.getByRole("link", { name: "Download MP3" });
  await expect(mp3Link).toBeVisible({ timeout: RENDER_TIMEOUT_MS });
  const mp3 = await Promise.all([page.waitForEvent("download"), mp3Link.click()]);
  expect(mp3[0].suggestedFilename()).toBe("Record me (Master).mp3");
  await expect(
    dialog.getByRole("region", { name: "Master history" }).getByText(/LUFS/u).first(),
  ).toBeVisible();
  await page.keyboard.press("Escape");

  // The same steps by keyboard: preview, switch sides, open the notes and export.
  await page.locator("body").click({ position: { x: 1, y: 1 } });
  await page.keyboard.press("Enter");
  await waitForRenders(page);
  await page.keyboard.press("c");
  await expect(
    page.getByRole("region", { name: "Player" }).getByRole("radio", { name: "Original" }),
  ).toHaveAttribute("aria-checked", "true");
  await page.keyboard.press("f");
  const notes = page.getByRole("dialog", { name: "Engineer notes" });
  await expect(notes).toBeVisible();
  await page.keyboard.press("Escape");
  await expect(notes).toBeHidden();
  await page.keyboard.press("e");
  await expect(page.getByRole("dialog", { name: "Export" })).toBeVisible();
});
