import { expect, test } from "@playwright/test";
import { bar, signedInWithSong, waitForSaved } from "./support/songs.js";
import { openArtistSession } from "./support/session.js";
import { API, hasNoHorizontalScroll, writeHeaders } from "./support/stack.js";
import { readyBeat, saveLyrics, songWithBeat } from "./support/takes.js";

const SIX_BARS = Array.from({ length: 6 }, (_, index) => `raat ki line ${String(index + 1)}`);

test("E2E-SONG-11 the write page leads with its heading and the margin co-writer rewrites a bar", async ({
  page,
  context,
  request,
}) => {
  await page.setViewportSize({ width: 1440, height: 900 });
  await signedInWithSong(page, context, request);
  const heading = page.getByRole("heading", { level: 1 });
  await expect(heading).toHaveText("Pehla bar likho.");
  await expect(page.getByText("Nothing down yet", { exact: false })).toBeVisible();

  await bar(page, 1).click();
  await page.keyboard.type("Raaste mushkil the, par maine seekha street pe");
  await page.keyboard.press("Enter");
  await page.keyboard.type("Haar ke baad hi milti hai khushi jeet pe");
  await waitForSaved(page);
  // One verse, no hook yet: the page asks for the hook, and the facts say what is down.
  await expect(heading).toHaveText("Hook likho.");
  await expect(page.getByText(/^Draft \d+ · edited just now · Verse is down$/u)).toBeVisible();
  await expect(page.getByRole("figure", { name: /^Syllables per bar/u })).toBeVisible();

  await page.getByRole("button", { name: "Select bar 1" }).click();
  await page.getByRole("button", { name: "Co-writer", exact: true }).click();
  const margin = page.getByRole("complementary", { name: "Studio panel" });
  await margin
    .getByRole("toolbar", { name: "Co-writer tools" })
    .getByRole("button", { name: "Rewrite" })
    .click();
  await margin
    .getByRole("form", { name: "Rewrite options" })
    .getByRole("button", { name: "Run" })
    .click();
  const tray = page.getByRole("dialog", { name: "Rewrite suggestion" });
  await expect(tray.getByRole("region", { name: "Original" })).toContainText("street pe", {
    timeout: 15_000,
  });
  await tray.getByRole("button", { name: "Accept", exact: true }).click();
  await expect(tray).toBeHidden();
  await expect(bar(page, 1)).toHaveValue(/Stub/u);
  await waitForSaved(page);

  // The writer loop's card sits on the page under the lyrics, not in the margin.
  await margin
    .getByRole("toolbar", { name: "Co-writer tools" })
    .getByRole("button", { name: "Verse" })
    .click();
  const verse = margin.getByRole("form", { name: "Verse options" });
  await verse.getByLabel("Anything to add? (optional)").fill("[[slow]]");
  await verse.getByRole("button", { name: "Run" }).click();
  const sheet = page.getByRole("article", { name: "Hook likho." });
  const progress = sheet.getByRole("region", { name: "Verse progress" });
  await expect(progress).toBeVisible();
  await expect(margin.getByRole("region", { name: "Verse progress" })).toHaveCount(0);
  await progress.getByRole("button", { name: "Stop" }).click();
  await expect(verse.getByText("Stopped. Nothing was added to your song.")).toBeVisible();
});

test("E2E-SONG-12 a bar number moves the playhead and the playing bar is marked", async ({
  page,
  context,
  request,
}) => {
  test.setTimeout(120_000);
  await page.setViewportSize({ width: 1440, height: 900 });
  const session = await openArtistSession(context, request);
  await session.signIn();
  const songId = await songWithBeat(page.request, await readyBeat(page.request));
  await saveLyrics(page.request, songId, SIX_BARS);
  await page.goto(`/songs/${songId}/write`);
  await expect(page.getByRole("heading", { level: 1 })).toHaveText("Hook likho.");

  // Bar 5 starts four bars into the beat, before the beat has ever played.
  await page.getByRole("button", { name: "Select bar 5" }).click();
  await expect(page.getByText("005.1.1", { exact: true })).toBeVisible();
  await page.getByRole("button", { name: /^Timeline/u }).click();
  await expect(page.getByRole("region", { name: "Timeline" })).toBeVisible();
  await expect(page.getByText("005.1.1", { exact: true })).toBeVisible();

  await page.getByRole("button", { name: "Select bar 2" }).click();
  await expect(page.getByText("002.1.1", { exact: true })).toBeVisible();
  await page.getByRole("button", { name: "Play", exact: true }).click();
  const playing = page.locator("li[data-playing]");
  await expect(playing).toHaveCount(1, { timeout: 15_000 });
  await expect(playing.getByRole("textbox")).toHaveAccessibleName(/^Bar [2-6]$/u);
  await page.getByRole("button", { name: "Pause", exact: true }).click();
  await expect(playing).toHaveCount(0);
});

test("E2E-SONG-14 a long brief's starter ideas wrap inside the co-writer panel", async ({
  page,
  context,
  request,
}) => {
  await page.setViewportSize({ width: 1440, height: 900 });
  const session = await openArtistSession(context, request);
  await session.signIn();
  const songId = await songWithBeat(context.request, await readyBeat(context.request));
  const saved = await context.request.patch(`${API}/songs/${songId}`, {
    headers: { ...writeHeaders(), "Content-Type": "application/merge-patch+json" },
    data: JSON.stringify({
      brief: { theme: "Internet sab ka hai: keep the web free and open for everyone, always" },
    }),
  });
  expect(saved.status()).toBe(200);

  await page.goto(`/songs/${songId}/write`);
  await page.getByRole("button", { name: "Co-writer", exact: true }).click();
  const conversation = page.getByRole("region", { name: "Conversation" });
  await expect(conversation.getByRole("button", { name: /^Shape the concept/u })).toBeVisible();
  const panel = await conversation.boundingBox();
  const starters = conversation.getByRole("button");
  await expect(starters).toHaveCount(2);
  for (const starter of await starters.all()) {
    const box = await starter.boundingBox();
    expect(box?.x).toBeGreaterThanOrEqual(panel?.x ?? Number.POSITIVE_INFINITY);
    expect((box?.x ?? 0) + (box?.width ?? 0)).toBeLessThanOrEqual(
      (panel?.x ?? 0) + (panel?.width ?? 0),
    );
  }
});

test.describe("phone", () => {
  test.use({ viewport: { width: 390, height: 844 }, hasTouch: true });

  test("E2E-SONG-13 on a phone the co-writer opens as a bottom sheet over the page", async ({
    page,
    context,
    request,
  }) => {
    await signedInWithSong(page, context, request);
    await expect(page.getByRole("heading", { level: 1 })).toHaveText("Pehla bar likho.");
    expect(await hasNoHorizontalScroll(page)).toBe(true);

    // On a phone the toolbar button shows only its icon.
    await page.locator("button:has(svg.lucide-sparkles)").click();
    const sheet = page.getByRole("dialog", { name: "Co-writer" });
    await expect(sheet.getByRole("toolbar", { name: "Co-writer tools" })).toBeVisible();
    const box = await sheet.boundingBox();
    expect(box).not.toBeNull();
    // A bottom sheet: full width, anchored to the bottom of the screen.
    expect(Math.round(box?.width ?? 0)).toBe(390);
    expect(Math.round((box?.y ?? 0) + (box?.height ?? 0))).toBe(844);
    await page.keyboard.press("Escape");
    await expect(sheet).toHaveCount(0);
  });
});
