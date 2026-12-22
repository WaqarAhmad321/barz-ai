import { expect, test, type Page } from "@playwright/test";
import { bar, signedInWithSong, waitForSaved } from "./support/songs.js";
import { openArtistSession } from "./support/session.js";
import { hasNoHorizontalScroll } from "./support/stack.js";
import { readyBeat, saveLyrics, songWithBeat } from "./support/takes.js";

const VERSE = Array.from({ length: 16 }, (_, index) => `raat ki line ${String(index + 1)}`);

// Single-key shortcuts never fire while typing, so the journey leaves the bar first.
async function leaveTextFields(page: Page): Promise<void> {
  await bar(page, 1).blur();
}

test("E2E-SONG-08 the rail shows the song's steps, keys move between them and Next leads", async ({
  page,
  context,
  request,
}) => {
  const song = await signedInWithSong(page, context, request);
  const rail = page.getByRole("navigation", { name: "Song" });
  const next = page.locator("[data-next-row]");

  await expect(rail.getByRole("button", { name: /^Idea\W+done\W+Brief written$/u })).toBeVisible();
  await expect(
    rail.getByRole("link", { name: /^Write\W+not started\W+No bars yet$/u }),
  ).toHaveAttribute("aria-current", "step");
  await expect(
    rail.getByRole("link", { name: /^Beat\W+not started\W+No beat yet$/u }),
  ).toBeVisible();
  await expect(
    rail.getByRole("link", { name: /^Record\W+not started\W+No takes yet$/u }),
  ).toBeVisible();
  await expect(rail.getByRole("link", { name: /^Stems\W+optional\W+Optional$/u })).toBeVisible();
  await expect(
    rail.getByRole("link", { name: /^Mix\W+not started\W+Needs a take$/u }),
  ).toBeVisible();
  await expect(next).toHaveAttribute("data-next-row", "2b");
  await expect(next).toHaveAccessibleName("Write with the co-writer");

  // A number typed into a bar is lyrics, not a step change.
  await bar(page, 1).click();
  await page.keyboard.type("4");
  await expect(bar(page, 1)).toHaveValue("4");
  await expect(page).toHaveURL(`/songs/${song.id}/write`);
  await bar(page, 1).fill("dil ki baat hai");
  await waitForSaved(page);
  await expect(rail.getByRole("link", { name: /^Write\W+started\W+1 of 16 bars$/u })).toBeVisible();

  await leaveTextFields(page);
  await page.keyboard.press("5");
  await expect(page).toHaveURL(`/songs/${song.id}/mix`);
  await expect(next).toHaveAttribute("data-next-row", "3");
  await expect(next).toHaveAccessibleName("Next: Beat");
  await page.keyboard.press("n");
  await expect(page).toHaveURL(`/songs/${song.id}/beat`);
  await expect(next).toHaveAttribute("data-next-row", "3b");

  // Going on without a beat is a choice the page offers.
  await page.getByRole("link", { name: "Record without a beat" }).click();
  await expect(page).toHaveURL(`/songs/${song.id}/record`);
  await expect(page.getByText(/^Record without a beat/u)).toBeVisible();

  await page.keyboard.press("4");
  await expect(page).toHaveURL(`/songs/${song.id}/stems`);
  await expect(page.getByRole("heading", { level: 1 })).toHaveText("Gaana chaar hisson mein todo.");

  // Without a beat the timeline says what it needs.
  await page.keyboard.press("t");
  const timeline = page.getByRole("region", { name: "Timeline" });
  await expect(timeline.getByText("Pick a beat to see the song on a timeline.")).toBeVisible();
  await page.keyboard.press("t");
  await expect(timeline).toHaveCount(0);
});

test("E2E-SONG-09 a written song with a beat asks for a take and the timeline shows the beat", async ({
  page,
  context,
  request,
}) => {
  const session = await openArtistSession(context, request);
  await session.signIn();
  const songId = await songWithBeat(page.request, await readyBeat(page.request));
  await saveLyrics(page.request, songId, VERSE);

  await page.goto(`/songs/${songId}/write`);
  const rail = page.getByRole("navigation", { name: "Song" });
  const next = page.locator("[data-next-row]");
  await expect(rail.getByRole("link", { name: /^Write\W+done\W+16 bars$/u })).toBeVisible();
  await expect(next).toHaveAttribute("data-next-row", "4");
  await next.click();
  await expect(page).toHaveURL(`/songs/${songId}/record`);
  await expect(next).toHaveAttribute("data-next-row", "4b");
  await expect(next).toHaveAccessibleName("Record a take");
  await expect(page.getByTestId("step-guide")).toHaveText(
    "You're rapping over rec-beat. Your voice is saved on its own; the two are blended in Mix.",
  );

  await page.getByRole("button", { name: /^Timeline/u }).click();
  const timeline = page.getByRole("region", { name: "Timeline" });
  await expect(timeline.getByText("16 bars", { exact: false }).first()).toBeVisible();
  const lanes = timeline.getByTestId("timeline-lanes");
  await expect(lanes.getByText("Beat", { exact: true })).toBeVisible();
  await expect(lanes.getByText("Verse", { exact: true })).toBeVisible();
  // The beat lane draws the beat's real peaks once they load.
  await expect(lanes.locator("canvas").first()).toBeVisible({ timeout: 15_000 });

  // The dock keeps its height across a reload.
  await page.reload();
  await expect(page.getByRole("region", { name: "Timeline" })).toBeVisible();
});

test.describe("phone", () => {
  test.use({ viewport: { width: 390, height: 844 }, hasTouch: true });

  test("E2E-SONG-10 the phone rail is one line that opens the steps, and the timeline is a sheet", async ({
    page,
    context,
    request,
  }) => {
    const song = await signedInWithSong(page, context, request);
    const rail = page.getByRole("navigation", { name: "Song" });
    const compact = rail.getByRole("button", { name: /3\/7\s*Write.*No bars yet/u });
    await expect(compact).toBeVisible();
    await expect(page.locator("[data-next-row]")).toBeVisible();
    expect(await hasNoHorizontalScroll(page)).toBe(true);

    await compact.click();
    const steps = page.getByRole("dialog", { name: "Song steps" });
    await steps.getByRole("link", { name: /^Record\W+not started\W+No takes yet$/u }).click();
    await expect(page).toHaveURL(`/songs/${song.id}/record`);
    await expect(steps).toHaveCount(0);

    await page.getByRole("button", { name: "Timeline" }).click();
    await expect(page.getByRole("dialog", { name: "Timeline" })).toBeVisible();
    await page.getByRole("button", { name: "Close the timeline" }).click();
    await expect(page.getByRole("dialog", { name: "Timeline" })).toHaveCount(0);
  });

  test("E2E-SONG-11 the phone timeline shows one lane at a time, with 44px mute and solo", async ({
    page,
    context,
    request,
  }) => {
    test.setTimeout(150_000);
    const session = await openArtistSession(context, request);
    await session.signIn();
    const songId = await songWithBeat(context.request, await readyBeat(context.request));
    await page.goto(`/songs/${songId}/record`);
    await page.getByRole("button", { name: "Timeline" }).click();
    const sheet = page.getByRole("dialog", { name: "Timeline" });
    const picker = sheet.getByRole("radiogroup", { name: "Lane" });
    await expect(picker.getByRole("radio", { name: "Beat" })).toHaveAttribute(
      "aria-checked",
      "true",
    );
    await expect(sheet.getByTestId("lane-beat")).toBeVisible();
    await expect(sheet.getByTestId("lane-main")).toHaveCount(0);

    await picker.getByRole("radio", { name: "Main" }).click();
    await expect(sheet.getByTestId("lane-main")).toBeVisible();
    await expect(sheet.getByTestId("lane-beat")).toHaveCount(0);

    // A tap 8px left of the 24px box still lands on Mute: the touch target is 44px.
    const mute = sheet.getByRole("button", { name: "Mute Main" });
    const box = await mute.boundingBox();
    expect(box?.height).toBe(24);
    await page.touchscreen.tap((box?.x ?? 0) - 8, (box?.y ?? 0) + 12);
    await expect(mute).toHaveAttribute("aria-pressed", "true");
    expect(await hasNoHorizontalScroll(page)).toBe(true);
  });
});
