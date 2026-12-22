import { expect, test } from "@playwright/test";
import { fakeMicrophoneFile, voiceLike } from "./support/audio-files.js";
import { openArtistSession } from "./support/session.js";
import { analysedTake, readyBeat, saveLyrics, songWithBeat } from "./support/takes.js";

test.use({
  launchOptions: {
    args: [
      "--use-fake-ui-for-media-stream",
      "--use-fake-device-for-media-stream",
      `--use-file-for-fake-audio-capture=${fakeMicrophoneFile()}`,
    ],
  },
});

test("E2E-REC-01 record a take over the beat, keep it and play it back", async ({
  page,
  context,
  request,
}) => {
  test.setTimeout(180_000);
  const session = await openArtistSession(context, request);
  await session.signIn();
  const songId = await songWithBeat(context.request, await readyBeat(context.request));

  // The old record screen's address lands on the booth.
  await page.goto(`/songs/${songId}/record/new`);
  await expect(page).toHaveURL(new RegExp(`/songs/${songId}/record#booth$`, "u"));
  const record = page.getByRole("button", { name: "Record", exact: true });
  await expect(record).toBeFocused();
  await page.getByRole("button", { name: "Use my microphone" }).click();
  await expect(page.getByRole("group", { name: "Input level" })).toContainText(
    /−?\d+ dB|Too loud/u,
  );
  await expect(record).toBeEnabled({ timeout: 30_000 });
  await page.getByRole("button", { name: "Booth settings" }).click();
  const settings = page.getByRole("dialog", { name: "Booth settings" });
  await expect(settings.getByText(/Recording over “rec-beat”/u)).toBeVisible();
  await expect(settings.getByText(/Estimated latency \d+ ms/u)).toBeVisible();
  await expect(settings.getByLabel("Input")).toBeVisible();
  await settings.getByLabel("Count-in length").selectOption("2");
  await page.keyboard.press("Escape");
  await expect(settings).toHaveCount(0);
  await record.click();
  await expect(page.getByRole("region", { name: "Recording" })).toBeVisible();
  await page.waitForTimeout(5000);
  await page
    .getByRole("region", { name: "Booth" })
    .getByRole("button", { name: "Stop recording" })
    .click();
  await expect(page.getByText(/Recorded \d+:\d+/u)).toBeVisible();
  await page.getByRole("button", { name: "Keep", exact: true }).click();

  await expect(page.getByRole("region", { name: "Review" })).toHaveCount(0, { timeout: 30_000 });
  await expect(page.getByRole("link", { name: "Take 1" })).toBeVisible();
  await expect(page.getByText("Getting your take ready")).toHaveCount(0, { timeout: 60_000 });
  await page.getByRole("link", { name: "Take 1" }).click();
  await expect(page.getByText(/Latency \d+ ms \(estimated\)/u)).toBeVisible();
  await expect(page.getByRole("button", { name: "Play over the beat" })).toBeEnabled({
    timeout: 30_000,
  });

  const timing = page.getByRole("region", { name: "Timing" });
  await timing.getByRole("button", { name: "+10 ms" }).click();
  await timing.getByRole("button", { name: "Save", exact: true }).click();
  await expect(page.getByText("Nudge saved.")).toBeVisible();
});

test("E2E-REC-02 upload a take and compare two takes", async ({ page, context, request }) => {
  test.setTimeout(180_000);
  const session = await openArtistSession(context, request);
  await session.signIn();
  const songId = await songWithBeat(context.request, await readyBeat(context.request));
  await page.goto(`/songs/${songId}/record`);
  await expect(page.getByText("No takes yet", { exact: true })).toBeVisible();
  for (const name of ["verse-a.wav", "verse-b.wav"]) {
    await page.getByLabel("Choose a take file").setInputFiles({
      name,
      mimeType: "audio/wav",
      buffer: voiceLike(name === "verse-a.wav" ? 8 : 9),
    });
    await expect(page.getByRole("button", { name: "Upload a take" })).toBeEnabled({
      timeout: 30_000,
    });
  }
  await expect(page.getByRole("link", { name: "Take 2" })).toBeVisible();
  await page.getByRole("button", { name: "Upload a take" }).click();
  await expect(
    page.getByRole("dialog", { name: "Upload a take" }).getByLabel("The file"),
  ).toBeVisible();
  await page.keyboard.press("Escape");
  await expect(page.getByText("Getting your take ready")).toHaveCount(0, { timeout: 60_000 });
  await page.getByRole("button", { name: "Compare takes" }).click();
  await page.getByLabel("Select Take 1 to compare").check();
  await page.getByLabel("Select Take 2 to compare").check();
  await page.getByRole("link", { name: "Compare A/B" }).click();
  await expect(page.getByRole("heading", { name: "Compare two takes" })).toBeVisible();
  await expect(page.getByRole("button", { name: "Play" })).toBeEnabled({ timeout: 30_000 });
  await page.getByRole("button", { name: "Take B" }).click();
  await expect(page.getByRole("button", { name: "Take B" })).toHaveAttribute(
    "aria-pressed",
    "true",
  );
});

test("E2E-REC-05 the booth records onto the timeline and the kept take plays on the transport", async ({
  page,
  context,
  request,
}) => {
  test.setTimeout(180_000);
  const session = await openArtistSession(context, request);
  await session.signIn();
  const songId = await songWithBeat(context.request, await readyBeat(context.request));
  await saveLyrics(
    context.request,
    songId,
    Array.from({ length: 8 }, (_, index) => `booth ki line ${String(index + 1)}`),
  );

  await page.goto(`/songs/${songId}/record`);
  const heading = page.getByRole("heading", { level: 1 });
  await expect(heading).toHaveText("Verse record karo.");
  await expect(heading).toHaveAttribute("lang", "ur-Latn");
  await expect(page.getByRole("list", { name: "Teleprompter" })).toContainText("booth ki line 1");
  const booth = page.getByRole("region", { name: "Booth" });
  await expect(booth.getByText("Main · next is Take 1", { exact: true })).toBeVisible();

  await page.getByRole("button", { name: /^Timeline/u }).click();
  const lanes = page.getByRole("region", { name: "Timeline" }).getByTestId("timeline-lanes");
  await expect(lanes.getByText("Main", { exact: true })).toBeVisible();

  await page.getByRole("button", { name: "Use my microphone" }).click();
  await expect(page.getByRole("button", { name: "Count-in" })).toHaveAttribute(
    "aria-pressed",
    "true",
  );
  const record = page.getByRole("button", { name: "Record", exact: true });
  await expect(record).toBeEnabled({ timeout: 30_000 });
  await record.click();

  // One measure of count-in at 90 BPM, then the take grows live in rec on the Main lane.
  const recording = page.getByRole("region", { name: "Recording" });
  await expect(recording.getByText("Count-in: come in on the next bar.")).toBeVisible();
  await expect(recording.getByText(/^Recording\. Space or R/u)).toBeVisible({
    timeout: 10_000,
  });
  const live = lanes.getByTestId("live-take");
  await expect(live).toHaveAttribute("data-state", "recording");
  await expect(live).toContainText("REC");
  const early = (await live.boundingBox())?.width ?? 0;
  await page.waitForTimeout(2500);
  const later = (await live.boundingBox())?.width ?? 0;
  expect(later).toBeGreaterThan(early);
  // The shell's transport is the one clock: its button stops the take.
  await page.getByRole("button", { name: "Stop recording" }).last().click();
  await expect(live).toHaveAttribute("data-state", "review");
  await expect(page.getByText(/Recorded \d+:\d+/u)).toBeVisible();

  await page.getByRole("button", { name: "Keep", exact: true }).click();
  await expect(live).toHaveCount(0, { timeout: 30_000 });
  const clip = lanes.getByTestId("take-clip");
  await expect(clip).toBeVisible({ timeout: 60_000 });
  await expect(clip).toHaveAttribute("data-playing", "true");
  await expect(page.getByRole("heading", { level: 1 })).toHaveText("Ab doubles record karo.");
  await expect(booth.getByText("Main · next is Take 2", { exact: true })).toBeVisible();

  // The kept take plays through the transport; mute and solo are one state across the lanes.
  const transportPlay = page.getByRole("button", { name: "Play", exact: true });
  await transportPlay.click();
  await expect(page.getByRole("button", { name: "Pause", exact: true })).toBeVisible({
    timeout: 30_000,
  });
  const mainLane = lanes.getByTestId("lane-main");
  const beatLane = lanes.getByTestId("lane-beat");
  await expect(mainLane).toHaveAttribute("data-audible", "true");
  await lanes.getByRole("button", { name: "Mute Main" }).click();
  await expect(lanes.getByRole("button", { name: "Mute Main" })).toHaveAttribute(
    "aria-pressed",
    "true",
  );
  await expect(mainLane).toHaveAttribute("data-audible", "false");
  await lanes.getByRole("button", { name: "Mute Main" }).click();
  await lanes.getByRole("button", { name: "Solo Main" }).click();
  await expect(mainLane).toHaveAttribute("data-audible", "true");
  await expect(beatLane).toHaveAttribute("data-audible", "false");
  await page.getByRole("button", { name: "Pause", exact: true }).click();
  await expect(transportPlay).toBeVisible();

  // Loop sits on the transport bar and marks its section on the timeline.
  await page.getByRole("button", { name: "Loop", exact: true }).click();
  await expect(page.getByRole("button", { name: "Loop", exact: true })).toHaveAttribute(
    "aria-pressed",
    "true",
  );
  await expect(lanes.getByTestId("loop-region")).toBeVisible();
});

test("E2E-REC-06 one key records and stops, and a take is starred, moved and deleted from its row", async ({
  page,
  context,
  request,
}) => {
  test.setTimeout(240_000);
  await page.setViewportSize({ width: 1440, height: 900 });
  const session = await openArtistSession(context, request);
  await session.signIn();
  const beatId = await readyBeat(context.request);
  const songId = await songWithBeat(context.request, beatId);
  await saveLyrics(context.request, songId, ["Raaste mushkil the par main ruka nahin"]);
  await analysedTake(context.request, songId, beatId, voiceLike(8));

  // A co-writer left open on Write doesn't take the booth's room.
  await page.goto(`/songs/${songId}/write`);
  await page.getByRole("button", { name: "Co-writer", exact: true }).click();
  const panel = page.getByRole("complementary", { name: "Studio panel" });
  await expect(panel).toBeVisible();
  await page.keyboard.press("Control+3");
  await expect(page).toHaveURL(`/songs/${songId}/record`);
  const booth = page.getByRole("region", { name: "Booth" });
  await expect(booth.getByText("Main · next is Take 2", { exact: true })).toBeVisible();
  await expect(panel).toHaveCount(0);

  // The row says what the analysis found, in milliseconds.
  const takes = page.getByRole("region", { name: "Takes" });

  // The Takes column follows a drag of its edge and keeps its width across a reload.
  const widthOf = async () => (await takes.boundingBox())?.width ?? 0;
  const before = await widthOf();
  const edge = await page.getByRole("button", { name: "Resize the takes column" }).boundingBox();
  if (edge === null) throw new Error("The takes column has no resize edge.");
  await page.mouse.move(edge.x + edge.width / 2, edge.y + 200);
  await page.mouse.down();
  await page.mouse.move(edge.x + edge.width / 2 - 120, edge.y + 200, { steps: 4 });
  await page.mouse.up();
  expect(await widthOf()).toBeCloseTo(before + 120, 0);
  await page.reload();
  await expect.poll(widthOf).toBeCloseTo(before + 120, 0);
  await expect(takes.getByText(/\d+ ms|Sits on the beat|clear timing/u).first()).toBeVisible();

  // On a fresh page one press of R opens the microphone and records; R again stops.
  await page.getByRole("radio", { name: "Double" }).check({ force: true });
  await expect(booth.getByText("Double · next is Take 2", { exact: true })).toBeVisible();
  await page.keyboard.press("r");
  await expect(page.getByRole("region", { name: "Recording" })).toBeVisible({ timeout: 30_000 });
  await page.waitForTimeout(6000);
  await page.keyboard.press("r");
  await page.getByRole("button", { name: "Keep", exact: true }).click();
  const doubles = takes.getByRole("region", { name: "Double" });
  await expect(doubles.getByRole("link", { name: "Take 2" })).toBeVisible({ timeout: 30_000 });

  const star = page.getByRole("button", { name: "Star Take 2" });
  await expect(star).toBeEnabled({ timeout: 60_000 });
  await star.click();
  await expect(star).toHaveAttribute("aria-pressed", "true");

  await page.getByRole("button", { name: "Options for Take 2" }).click();
  await page.getByRole("menuitemradio", { name: "Ad-lib" }).click();
  await expect(
    takes.getByRole("region", { name: "Ad-lib" }).getByRole("link", { name: "Take 2" }),
  ).toBeVisible();
  await page.getByRole("button", { name: "Options for Take 2" }).click();
  await page.getByRole("menuitem", { name: "Delete" }).click();
  const confirm = page.getByRole("alertdialog", { name: "Delete “Take 2”?" });
  await confirm.getByRole("button", { name: "Keep it" }).click();
  await expect(takes.getByRole("link", { name: "Take 2" })).toBeVisible();
  await page.getByRole("button", { name: "Options for Take 2" }).click();
  await page.getByRole("menuitem", { name: "Delete" }).click();
  await confirm.getByRole("button", { name: "Delete take" }).click();
  await expect(takes.getByRole("link", { name: "Take 2" })).toHaveCount(0);
});
