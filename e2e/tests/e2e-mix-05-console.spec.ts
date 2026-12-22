import { expect, test } from "@playwright/test";
import { voiceLike } from "./support/audio-files.js";
import { openArtistSession } from "./support/session.js";
import { API, writeHeaders } from "./support/stack.js";
import { analysedTake, field, readyBeat, saveLyrics, songWithBeat } from "./support/takes.js";

const RENDER_TIMEOUT_MS = 180_000;
const COMPACT_DOCK_PX = 160;
const METER_FLOOR_DB = -60;
// Sixteen written bars, so the Next button is past Write and offers the Mix step's own rows.
const LYRICS = Array.from({ length: 16 }, (_, index) => `Bar ${String(index + 1)} raat ki shift`);

test("E2E-MIX-05 mix on the console: strips, fader, live effect, shared mute and solo, render via Next, before and after", async ({
  page,
  context,
  request,
}) => {
  test.setTimeout(420_000);
  const session = await openArtistSession(context, request);
  await session.signIn();
  const beatId = await readyBeat(context.request);
  const songId = await songWithBeat(context.request, beatId);
  await saveLyrics(context.request, songId, LYRICS);
  await analysedTake(context.request, songId, beatId, voiceLike(8));

  await page.goto(`/songs/${songId}/mix`);
  await expect(page.getByRole("heading", { name: "Awaaz ko beat mein bithao." })).toBeVisible();
  const next = page.locator("[data-next-row]");
  await expect(next).toHaveAttribute("data-next-row", "5a", { timeout: 15_000 });
  await expect(next).toHaveAccessibleName("Create the mix");
  await page.getByRole("button", { name: "Mix this song" }).click();

  // One strip per track of the song, docked over the timeline, which compacts beside it.
  const mixConsole = page.getByRole("region", { name: "Console" });
  await expect(mixConsole.getByRole("region", { name: "Beat strip" })).toBeVisible({
    timeout: 30_000,
  });
  const main = mixConsole.getByRole("region", { name: "Main strip" });
  await expect(main).toBeVisible();
  await expect(main.getByText(/^Auto \(after first mix\) · Trim 0\.0 dB$/u)).toBeVisible();
  await page.getByRole("button", { name: /^Timeline/u }).click();
  const timeline = page.getByRole("region", { name: "Timeline" });
  await expect(timeline).toBeVisible();
  expect((await timeline.boundingBox())?.height).toBe(COMPACT_DOCK_PX);

  // The fader writes the mix.
  await main.getByRole("slider", { name: "Main fader" }).focus();
  await page.keyboard.press("ArrowUp");
  await page.keyboard.press("ArrowUp");
  await expect(main.getByText(/· Trim \+1\.0 dB$/u)).toBeVisible();
  await expect(page.getByText(/^Saving…$/u)).toHaveCount(0, { timeout: 10_000 });
  const saved = await context.request.get(`${API}/songs/${songId}/mix`);
  expect(JSON.stringify(await saved.json())).toContain('"gain_trim_db":1,');

  // An effect chip opens its card in the rack; switching it off with live sound on drops the chip.
  await page.getByRole("switch", { name: "Live sound" }).click();
  const playLive = page.getByRole("button", { name: "Play live" });
  await expect(playLive).toBeEnabled({ timeout: 60_000 });
  await playLive.click();
  await expect(page.getByRole("button", { name: "Pause live" })).toBeVisible();
  const chips = main.getByRole("list", { name: "Main effects" });
  const firstChip = chips.getByRole("listitem").first().getByRole("button");
  const stage = (await firstChip.textContent()) ?? "";
  expect(stage.length).toBeGreaterThan(0);
  await firstChip.click();
  const stageSwitch = page.getByRole("switch", { name: `${stage} on` });
  await expect(stageSwitch).toBeInViewport();
  await expect(stageSwitch).toBeChecked();
  await stageSwitch.click();
  await expect(stageSwitch).not.toBeChecked();
  await expect(chips.getByRole("button", { name: stage, exact: true })).toHaveCount(0);
  await page.getByRole("button", { name: "Pause live" }).click();
  await page.getByRole("switch", { name: "Live sound" }).click();

  // Mute and solo are one state with the timeline's lanes.
  const lanes = timeline.getByTestId("timeline-lanes");
  await main.getByRole("button", { name: "Mute Main" }).click();
  await expect(lanes.getByRole("button", { name: "Mute Main" })).toHaveAttribute(
    "aria-pressed",
    "true",
  );
  await expect(lanes.getByTestId("lane-main")).toHaveAttribute("data-audible", "false");
  await lanes.getByRole("button", { name: "Mute Main" }).click();
  await expect(main.getByRole("button", { name: "Mute Main" })).toHaveAttribute(
    "aria-pressed",
    "false",
  );
  await lanes.getByRole("button", { name: "Solo Beat" }).click();
  await expect(
    mixConsole.getByRole("region", { name: "Beat strip" }).getByRole("button", {
      name: "Solo Beat",
    }),
  ).toHaveAttribute("aria-pressed", "true");
  await expect(lanes.getByTestId("lane-main")).toHaveAttribute("data-audible", "false");
  await lanes.getByRole("button", { name: "Solo Beat" }).click();

  // The meters follow the studio's transport.
  const transport = page.getByRole("group", { name: "Transport" });
  await transport.getByRole("button", { name: "Play", exact: true }).click();
  await expect(transport.getByRole("button", { name: "Pause", exact: true })).toBeVisible({
    timeout: 30_000,
  });
  await expect
    .poll(
      async () =>
        Number(
          await mixConsole
            .getByRole("meter", { name: "Master level" })
            .getAttribute("aria-valuenow"),
        ),
      { timeout: 15_000 },
    )
    .toBeGreaterThan(METER_FLOOR_DB);
  await transport.getByRole("button", { name: "Pause", exact: true }).click();

  // The Next button renders the mix; then before and after play.
  const rail = page.getByRole("navigation", { name: "Song" });
  await expect(next).toHaveAttribute("data-next-row", "5b");
  await expect(next).toHaveAccessibleName("Render the mix");
  await next.click();
  const masterSection = mixConsole.getByRole("region", { name: "Master section" });
  await expect(masterSection.getByText("Mix rendered. Before and after are ready.")).toBeVisible({
    timeout: RENDER_TIMEOUT_MS,
  });
  await expect(masterSection.getByText(/^Mix −?\d+\.\d LUFS$/u)).toBeVisible();
  await expect(rail.getByRole("link", { name: /^Mix , done: Mixed$/u })).toBeVisible({
    timeout: 15_000,
  });
  const playback = page.getByRole("region", { name: "Playback" });
  const play = playback.getByRole("button", { name: "Play", exact: true });
  await expect(play).toBeEnabled({ timeout: RENDER_TIMEOUT_MS });
  await play.click();
  await expect(playback.getByRole("button", { name: "Pause" })).toBeVisible();
  await playback.getByRole("radio", { name: "Before" }).click();
  await expect(playback.getByRole("radio", { name: "Before" })).toHaveAttribute(
    "aria-checked",
    "true",
  );
  await playback.getByRole("button", { name: "Pause" }).click();
});

test("E2E-MIX-05 a better take recorded after the mix gets in: use the starred take, swap, remove, add", async ({
  page,
  context,
  request,
}) => {
  test.setTimeout(420_000);
  const session = await openArtistSession(context, request);
  await session.signIn();
  const beatId = await readyBeat(context.request);
  const songId = await songWithBeat(context.request, beatId);
  const nameOf = async (takeId: string) =>
    field(await (await context.request.get(`${API}/takes/${takeId}`)).json(), "name");
  const first = await nameOf(await analysedTake(context.request, songId, beatId, voiceLike(8)));
  await page.goto(`/songs/${songId}/mix`);
  await page.getByRole("button", { name: "Mix this song" }).click();
  const strip = (name: string) => page.getByRole("region", { name: `${name} track`, exact: true });
  await expect(strip(first)).toBeVisible({ timeout: 30_000 });

  const betterId = await analysedTake(context.request, songId, beatId, voiceLike(9));
  const better = await nameOf(betterId);
  const starred = await context.request.patch(`${API}/takes/${betterId}`, {
    headers: { ...writeHeaders(), "Content-Type": "application/merge-patch+json" },
    data: JSON.stringify({ is_best: true }),
  });
  expect(starred.status()).toBe(200);
  const rail = page.getByRole("navigation", { name: "Song" });
  await rail.getByRole("link", { name: /^Record/u }).click();
  await expect(page.getByRole("heading", { name: "Awaaz ko beat mein bithao." })).toHaveCount(0);
  await rail.getByRole("link", { name: /^Mix/u }).click();

  // The page says the starred take is left out; one click puts it on the strip.
  const notices = page.getByRole("list", { name: "Starred takes not in this mix" });
  await expect(notices).toContainText(`this mix uses ${first}.`, { timeout: 15_000 });
  await notices.getByRole("button", { name: `Use ${better}` }).click();
  await expect(strip(better)).toBeVisible();
  await expect(notices).toHaveCount(0);
  await expect(page.getByText(/^Saving…$/u)).toHaveCount(0, { timeout: 10_000 });
  await page.reload();
  await expect(strip(better)).toBeVisible({ timeout: 30_000 });

  // The strip's own picker swaps back.
  await strip(better)
    .getByRole("combobox", { name: `${better}: swap the take` })
    .click();
  await page.getByRole("option", { name: first }).click();
  await expect(strip(first)).toBeVisible();
  await expect(page.getByText(/^Saving…$/u)).toHaveCount(0, { timeout: 10_000 });

  // A mix left with no vocal takes one again.
  await page.getByRole("button", { name: `Remove ${first}` }).click();
  await expect(page.getByText("No vocal in this mix. Pick a take to bring one in.")).toBeVisible();
  await page.getByRole("combobox", { name: "Take to add" }).click();
  await page.getByRole("option", { name: better }).click();
  await expect(strip(better)).toBeVisible();
  await expect(
    page.getByRole("region", { name: "Console" }).getByRole("region", { name: "Main strip" }),
  ).toBeVisible();
});

test("E2E-MIX-05 without a take, Next on Mix goes to Record", async ({
  page,
  context,
  request,
}) => {
  test.setTimeout(180_000);
  const session = await openArtistSession(context, request);
  await session.signIn();
  const beatId = await readyBeat(context.request);
  const songId = await songWithBeat(context.request, beatId);
  await saveLyrics(context.request, songId, LYRICS);

  await page.goto(`/songs/${songId}/mix`);
  const next = page.locator("[data-next-row]");
  await expect(next).toHaveAttribute("data-next-row", "4", { timeout: 15_000 });
  await expect(next).toHaveAccessibleName("Next: Record");
  await page.keyboard.press("n");
  await expect(page).toHaveURL(`/songs/${songId}/record`);
  await expect(next).toHaveAttribute("data-next-row", "4b");
});
