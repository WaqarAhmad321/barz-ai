import { expect, test } from "@playwright/test";
import { fakeMicrophoneFile, voiceLike } from "./support/audio-files.js";
import { openArtistSession } from "./support/session.js";
import { readyBeat, saveLyrics, songWithBeat } from "./support/takes.js";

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
  await expect(page.getByText(/Recording over “rec-beat”/u)).toBeVisible({ timeout: 30_000 });
  await page.getByRole("button", { name: "Use my microphone" }).click();
  await expect(page.getByText(/Input -?\d+ dBFS peak/u)).toBeVisible();
  await expect(page.getByText(/Estimated latency \d+ ms/u)).toBeVisible();
  const record = page.getByRole("button", { name: "Record", exact: true });
  await expect(record).toBeEnabled({ timeout: 30_000 });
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
  await expect(page.getByText("Processing", { exact: true })).toHaveCount(0, { timeout: 60_000 });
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
  await expect(page.getByText("Processing", { exact: true })).toHaveCount(0, { timeout: 60_000 });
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
  await expect(
    page.getByText("No takes yet · no main take · starts at bar 1 (Verse)"),
  ).toBeVisible();

  await page.getByRole("button", { name: /^Timeline/u }).click();
  const lanes = page.getByRole("region", { name: "Timeline" }).getByTestId("timeline-lanes");
  await expect(lanes.getByText("Main", { exact: true })).toBeVisible();

  await page.getByRole("button", { name: "Use my microphone" }).click();
  await page.getByLabel("Count-in").selectOption("1");
  const record = page.getByRole("button", { name: "Record", exact: true });
  await expect(record).toBeEnabled({ timeout: 30_000 });
  await record.click();

  // One measure of count-in at 90 BPM, then the take grows live in rec on the Main lane.
  const recording = page.getByRole("region", { name: "Recording" });
  await expect(recording.getByText("Count-in: come in on the next bar.")).toBeVisible();
  await expect(recording.getByText(/^Recording\. Space or the stop button/u)).toBeVisible({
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
