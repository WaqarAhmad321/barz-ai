import { expect, test, type Locator, type Page } from "@playwright/test";
import { voiceLike } from "./support/audio-files.js";
import { readOutput, tapOutput } from "./support/output-tap.js";
import { openArtistSession } from "./support/session.js";
import { analysedTake, readyBeat, songWithBeat } from "./support/takes.js";

const AUDIBLE_DB = -60;
const WINDOW_MS = 800;
const POSITION_TOLERANCE_S = 0.6;

function clockSeconds(text: string): number {
  const [minutes = "0", seconds = "0"] = text.split(":");
  return Number(minutes) * 60 + Number(seconds);
}

async function box(target: Locator) {
  const bounds = await target.boundingBox();
  if (bounds === null) throw new Error("The control isn't on screen.");
  return bounds;
}

async function drag(page: Page, target: Locator, dx: number, dy: number) {
  const bounds = await box(target);
  const x = bounds.x + bounds.width / 2;
  const y = bounds.y + bounds.height / 2;
  await page.mouse.move(x, y);
  await page.mouse.down();
  await page.mouse.move(x + dx, y + dy, { steps: 8 });
  await page.mouse.up();
}

test("E2E-MIX-07 the console plays live: vocal and beat, a fader while playing, original against mixed, resizing", async ({
  page,
  context,
  request,
}) => {
  test.setTimeout(180_000);
  page.setDefaultTimeout(15_000);
  await page.setViewportSize({ width: 1440, height: 900 });
  await tapOutput(page);
  const session = await openArtistSession(context, request);
  await session.signIn();
  const beatId = await readyBeat(context.request);
  const songId = await songWithBeat(context.request, beatId);
  await analysedTake(context.request, songId, beatId, voiceLike(18));

  await page.goto(`/songs/${songId}/mix`);
  await page.getByRole("button", { name: "Mix this song" }).click();
  const mixConsole = page.getByRole("region", { name: "Console" });
  const main = mixConsole.getByRole("region", { name: "Main strip" });
  await expect(main).toBeVisible({ timeout: 30_000 });

  // Space plays the mix, with nothing rendered.
  const player = page.getByRole("region", { name: "Player" });
  const transport = page.getByRole("group", { name: "Transport" });
  await expect(player.getByText("Mixed is ready to play")).toBeVisible();
  await page.keyboard.press("Space");
  await expect(player.getByText("Playing: Mixed")).toBeVisible({ timeout: 30_000 });
  await expect(player.getByText("Loading the beat and takes…")).toHaveCount(0);
  await page.waitForTimeout(WINDOW_MS * 2);
  const both = await readOutput(page);
  expect(both.voiceBandDb).toBeGreaterThan(AUDIBLE_DB);
  expect(both.clickBandDb).toBeGreaterThan(AUDIBLE_DB);

  // Muting one leaves the other: both really come from the live mix.
  await main.getByRole("button", { name: "Mute Main" }).click();
  await page.waitForTimeout(WINDOW_MS * 2);
  expect((await readOutput(page)).voiceBandDb).toBeLessThan(both.voiceBandDb - 20);
  await main.getByRole("button", { name: "Mute Main" }).click();
  await page.waitForTimeout(WINDOW_MS);

  // A fader dragged while playing changes the level, and playback goes on.
  const fader = main.getByRole("slider", { name: "Main fader" });
  const before = await readOutput(page);
  await drag(page, fader, 0, 60);
  expect(Number(await fader.getAttribute("aria-valuenow"))).toBeLessThan(-10);
  await page.waitForTimeout(WINDOW_MS);
  expect((await readOutput(page)).voiceBandDb).toBeLessThan(before.voiceBandDb - 6);
  await expect(player.getByText("Playing: Mixed")).toBeVisible();
  await fader.dblclick();
  await expect(fader).toHaveAttribute("aria-valuenow", "0");

  // Original and Mixed: same place, no gap, a different sound.
  const clock = async () =>
    clockSeconds((await transport.getByText(/^\d+:\d\d\.\d$/u).textContent()) ?? "");
  await page.waitForTimeout(WINDOW_MS);
  const mixed = await readOutput(page);
  const at = await clock();
  await mixConsole.getByRole("radio", { name: "Original" }).click();
  await expect(player.getByText("Playing: Original")).toBeVisible();
  const after = await clock();
  expect(after).toBeGreaterThanOrEqual(at);
  expect(after - at).toBeLessThan(POSITION_TOLERANCE_S);
  await page.waitForTimeout(WINDOW_MS);
  const original = await readOutput(page);
  expect(original.voiceBandDb).toBeGreaterThan(AUDIBLE_DB);
  const balance = (reading: typeof mixed) => reading.voiceBandDb - reading.clickBandDb;
  expect(Math.abs(balance(original) - balance(mixed))).toBeGreaterThan(1);
  await page.keyboard.press("c");
  await expect(player.getByRole("radio", { name: "Mixed" })).toHaveAttribute(
    "aria-checked",
    "true",
  );
  await page.keyboard.press("Space");
  await expect(player.getByText("Mixed is ready to play")).toBeVisible();

  // The console, the timeline and the side panel all resize, and remember it.
  const consoleEdge = page.getByRole("separator", { name: "Resize the console" });
  const height = (await box(mixConsole)).height;
  const faderHeight = (await box(fader)).height;
  await drag(page, consoleEdge, 0, -90);
  expect((await box(mixConsole)).height).toBeCloseTo(height + 90, 0);
  expect((await box(fader)).height).toBeCloseTo(faderHeight + 90, 0);
  await page.reload();
  await expect(mixConsole).toBeVisible({ timeout: 30_000 });
  expect((await box(mixConsole)).height).toBeCloseTo(height + 90, 0);
  await consoleEdge.focus();
  await page.keyboard.press("End");
  await expect(transport).toBeInViewport({ ratio: 1 });
  await expect(consoleEdge).toBeInViewport();
  await consoleEdge.dblclick();
  await expect.poll(async () => (await box(mixConsole)).height).toBe(height);

  const panel = page.getByRole("complementary", { name: "Studio panel" });
  await page.getByRole("button", { name: "Co-writer" }).click();
  await expect(panel).toBeVisible();
  const width = (await box(panel)).width;
  await drag(page, page.getByRole("separator", { name: "Resize the side panel" }), -80, 0);
  expect((await box(panel)).width).toBeCloseTo(width + 80, 0);
  await page.getByRole("button", { name: /^Timeline/u }).click();
  const timeline = page.getByRole("region", { name: "Timeline" });
  const dock = (await box(timeline)).height;
  await drag(page, page.getByRole("separator", { name: "Resize the timeline" }), 0, -60);
  expect((await box(timeline)).height).toBeCloseTo(dock + 60, 0);
});
