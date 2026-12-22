import { expect, test, type APIRequestContext } from "@playwright/test";
import { voiceLike } from "./support/audio-files.js";
import { openArtistSession } from "./support/session.js";
import { API, writeHeaders } from "./support/stack.js";
import { analysedTake, field, readyBeat, saveLyrics, songWithBeat } from "./support/takes.js";

const RENDER_TIMEOUT_MS = 240_000;
// Sixteen written bars, so the Next button's first open row after the mix is the master.
const LYRICS = Array.from({ length: 16 }, (_, index) => `Bar ${String(index + 1)} raat ki shift`);

// The mix and its first full render, through the API: Release starts from a mixed song.
async function mixedSong(request: APIRequestContext, songId: string): Promise<void> {
  const created = await request.post(`${API}/songs/${songId}/mix`, {
    headers: writeHeaders(),
    data: {},
  });
  expect(created.status()).toBe(201);
  const requested = await request.post(`${API}/songs/${songId}/mix/renders`, {
    headers: writeHeaders(),
    data: { kind: "mix", range: null, variant: "processed", solo: [] },
  });
  expect([200, 202]).toContain(requested.status());
  const body: unknown = await requested.json();
  const rendered: unknown =
    typeof body === "object" && body !== null && "render" in body ? body.render : body;
  const renderId = field(rendered, "id");
  await expect
    .poll(
      async () => field(await (await request.get(`${API}/renders/${renderId}`)).json(), "status"),
      { timeout: RENDER_TIMEOUT_MS, intervals: [2000] },
    )
    .toBe("ready");
}

test("E2E-MIX-06 release: master via Next, listen, compare, export, copy, re-master, finish", async ({
  page,
  context,
  request,
}) => {
  test.setTimeout(600_000);
  const session = await openArtistSession(context, request);
  await session.signIn();
  const beatId = await readyBeat(context.request);
  const songId = await songWithBeat(context.request, beatId);
  await saveLyrics(context.request, songId, LYRICS);
  await analysedTake(context.request, songId, beatId, voiceLike(8));
  await mixedSong(context.request, songId);

  // The rail's Release step opens its own page, which plays the master on its own player.
  await page.goto(`/songs/${songId}/write`);
  const rail = page.getByRole("navigation", { name: "Song" });
  await rail.getByRole("link", { name: /^Release/u }).click();
  await expect(page).toHaveURL(`/songs/${songId}/release`);
  await expect(page.getByRole("heading", { name: "Sun lo, phir bhej do." })).toBeVisible();
  await expect(page.getByText("This page has its own player")).toBeVisible();
  await expect(rail.getByRole("link", { name: /^Release.*Ready to master$/u })).toBeVisible({
    timeout: 15_000,
  });

  // Next masters the song; the job runs to the end and the loudness reads in words.
  const next = page.locator('[data-next-row="6b"]');
  await expect(next).toHaveAccessibleName(/Master the song/u);
  await next.click();
  const masterPanel = page.getByRole("region", { name: "Master" });
  const loudness = masterPanel.getByRole("region", { name: "Loudness" });
  await expect(loudness).toBeVisible({ timeout: RENDER_TIMEOUT_MS });
  await expect(loudness.getByText(/On target|LU quieter|LU louder/u)).toBeVisible();
  await expect(loudness.getByText(/^Peaks at /u)).toBeVisible();
  await expect(rail.getByRole("link", { name: /^Release.*Mastered$/u })).toBeVisible({
    timeout: 15_000,
  });

  // Listen, then switch to the mix and back.
  const listen = page.getByRole("region", { name: "Listen" });
  const play = listen.getByRole("button", { name: "Play", exact: true });
  await expect(play).toBeEnabled({ timeout: 30_000 });
  await play.click();
  await expect(listen.getByRole("button", { name: "Pause" })).toBeVisible();
  await listen.getByRole("radio", { name: "Mix" }).click();
  await expect(listen.getByRole("radio", { name: "Mix" })).toHaveAttribute("aria-checked", "true");
  await expect(listen.getByText("The mix, before mastering")).toBeVisible();
  await expect(listen.getByText(/^Level matched/u)).toBeVisible();
  await listen.getByRole("radio", { name: "Master" }).click();
  await listen.getByRole("button", { name: "Pause" }).click();

  // The WAV downloads under the song's name.
  const exportPanel = page.getByRole("region", { name: "Export" });
  const wav = exportPanel.getByRole("link", { name: "Download WAV" });
  await expect(wav).toBeVisible();
  const [file] = await Promise.all([page.waitForEvent("download"), wav.click()]);
  expect(file.suggestedFilename()).toBe("Record me (Master).wav");

  // The MP3 renders on request, tagged and named the same way.
  await exportPanel.getByRole("button", { name: "Make the MP3" }).click();
  const mp3 = exportPanel.getByRole("link", { name: "Download MP3" });
  await expect(mp3).toBeVisible({ timeout: RENDER_TIMEOUT_MS });
  const [mp3File] = await Promise.all([page.waitForEvent("download"), mp3.click()]);
  expect(mp3File.suggestedFilename()).toBe("Record me (Master).mp3");

  // The share card has the song's facts.
  const share = page.getByRole("region", { name: "Share" });
  await expect(share.getByText("Record me")).toBeVisible();
  await expect(share.getByText(/LUFS$/u)).toBeVisible();
  await context.grantPermissions(["clipboard-read", "clipboard-write"]);
  await share.getByRole("button", { name: "Copy the summary" }).click();
  await expect(page.getByText("Copied the summary")).toBeVisible();
  // A string expression: the journeys compile without the DOM's types.
  const clipboard: unknown = await page.evaluate("navigator.clipboard.readText()");
  const copied = typeof clipboard === "string" ? clipboard : "";
  expect(copied).toContain("Record me");
  expect(copied).toMatch(/LUFS/u);

  // A new target marks the master out of date until it is mastered again.
  const master = page.getByRole("region", { name: "Master" });
  await master.getByRole("radio", { name: /^Loud\b/u }).click();
  const stale = master.getByText("The target changed since this master. Master again to hear it.");
  await expect(stale).toBeVisible({ timeout: 15_000 });
  await master.getByRole("button", { name: "Master again" }).click();
  await expect(stale).toBeHidden();
  await expect(rail.getByRole("link", { name: /^Release.*Mastered$/u })).toBeVisible({
    timeout: RENDER_TIMEOUT_MS,
  });
  await expect(page.getByText(/mastered for Loud/u)).toBeVisible();

  // Back to the first target: its earlier master is reused, so the page must show that one.
  await master.getByRole("radio", { name: /^Streaming\b/u }).click();
  await expect(page.getByText(/mastered for Streaming/u)).toBeVisible({ timeout: 15_000 });
  await master.getByRole("button", { name: "Master again" }).click();
  await expect(page.getByText("Already rendered with these settings.")).toBeVisible({
    timeout: 15_000,
  });
  await expect(page.getByText(/mastered for Streaming/u)).toBeVisible();
  await expect(loudness.getByText(/target −14\.0 LUFS/u)).toBeVisible();
  await expect(stale).toBeHidden();
  await expect(wav).toBeVisible();

  // Marking it finished saves the Finished version and the rail says so.
  await page
    .getByRole("region", { name: "Finish" })
    .getByRole("button", { name: "Mark as finished" })
    .click();
  await expect(page.getByText("Saved a version: Finished")).toBeVisible();
  await expect(page.getByText("This song is finished.")).toBeVisible();
  await expect(rail.getByRole("link", { name: /^Release.*done.*Finished$/u })).toBeVisible();
  await expect(page.locator('[data-next-row="8"]')).toBeVisible();
});

test("E2E-MIX-06 release before a mix asks for one instead of failing", async ({
  page,
  context,
  request,
}) => {
  const session = await openArtistSession(context, request);
  await session.signIn();
  const songId = await songWithBeat(context.request, await readyBeat(context.request));
  await page.goto(`/songs/${songId}/release`);
  await expect(page.getByRole("heading", { name: "Sun lo, phir bhej do." })).toBeVisible();
  await expect(page.getByText("Mix the song first")).toBeVisible();
  await expect(page.getByText("Couldn't load the master")).toHaveCount(0);
  await page.getByRole("link", { name: "Go to Mix" }).click();
  await expect(page).toHaveURL(`/songs/${songId}/mix`);
});
