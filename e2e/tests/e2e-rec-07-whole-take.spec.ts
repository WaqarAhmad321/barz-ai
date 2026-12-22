import { expect, test, type Page } from "@playwright/test";
import { fakeMicrophoneFile, voiceLike } from "./support/audio-files.js";
import { openArtistSession } from "./support/session.js";
import { analysedTake, readyBeat, saveLyrics, songWithBeat } from "./support/takes.js";

test.use({
  viewport: { width: 1440, height: 900 },
  launchOptions: {
    args: [
      "--use-fake-ui-for-media-stream",
      "--use-fake-device-for-media-stream",
      `--use-file-for-fake-audio-capture=${fakeMicrophoneFile()}`,
    ],
  },
});

const BEAT_SECONDS = 20;
const LONG_TAKE_SECONDS = 30;

interface Start {
  readonly length: number;
  readonly offset: number;
  readonly duration: number;
}

// Logs what the browser is told to play, so a take cut short shows as a short duration.
async function logStarts(page: Page): Promise<void> {
  await page.addInitScript(`
    window.starts = [];
    const start = AudioBufferSourceNode.prototype.start;
    AudioBufferSourceNode.prototype.start = function (when, offset = 0, duration = Infinity) {
      if (duration !== Infinity) {
        window.starts.push({ length: this.buffer.duration, offset, duration });
      }
      start.apply(this, arguments);
    };
  `);
}

async function takeStarts(page: Page): Promise<Start[]> {
  return page.evaluate<Start[]>("window.starts.splice(0)");
}

function lasting(starts: readonly Start[], seconds: number): Start[] {
  return starts.filter((start) => Math.abs(start.length - seconds) < 0.1);
}

test("E2E-REC-07 a take plays from its first sample to its last, over the beat", async ({
  page,
  context,
  request,
}) => {
  test.setTimeout(240_000);
  await logStarts(page);
  const session = await openArtistSession(context, request);
  await session.signIn();
  const beatId = await readyBeat(context.request);
  const songId = await songWithBeat(context.request, beatId);
  await saveLyrics(context.request, songId, ["ek do teen", "char panch", "chhe saat", "aath nau"]);
  await analysedTake(context.request, songId, beatId, voiceLike(LONG_TAKE_SECONDS));

  // A loop left on from writing must not cut the take to the looped bars.
  await page.goto(`/songs/${songId}/write`);
  await page.getByRole("button", { name: "Loop", exact: true }).click();
  await page.keyboard.press("Control+3");
  await page.getByRole("button", { name: "Play the main take with the beat" }).click();
  await expect(page.getByRole("button", { name: "Pause the main take" })).toBeVisible();
  const main = await takeStarts(page);
  const [long] = lasting(main, LONG_TAKE_SECONDS);
  expect(long?.offset).toBe(0);
  expect(long?.duration).toBeCloseTo(LONG_TAKE_SECONDS, 1);
  expect(lasting(main, BEAT_SECONDS).at(-1)?.duration).toBeCloseTo(BEAT_SECONDS, 1);

  // The slider seeks on the press itself, past the beat's end, and follows a drag.
  const slider = page.getByRole("slider", { name: "Position in the song" });
  const box = await slider.boundingBox();
  if (box === null) throw new Error("The position slider is not on screen.");
  const middle = box.y + box.height / 2;
  await page.mouse.move(box.x + box.width * 0.8, middle);
  await page.mouse.down();
  await expect(slider).toHaveAttribute("aria-valuenow", /^2[45]$/u);
  await page.mouse.move(box.x + box.width * 0.5, middle, { steps: 4 });
  await expect(slider).toHaveAttribute("aria-valuenow", /^1[56]$/u);
  await page.mouse.up();
  await page.getByRole("button", { name: "Pause the main take" }).click();

  // A take with a count-in: the review plays all of it, and the lane's old take keeps quiet.
  await page.keyboard.press("r");
  await expect(page.getByRole("region", { name: "Recording" })).toBeVisible({ timeout: 30_000 });
  await page.waitForTimeout(6000);
  await page.keyboard.press("r");
  await takeStarts(page);
  // Another take can't be started over the one under review.
  await expect(
    page.getByRole("button", { name: "Play the main take with the beat" }),
  ).toBeDisabled();
  await page.getByRole("button", { name: "Play over the beat" }).click();
  const review = (await takeStarts(page)).filter((start) => start.length < BEAT_SECONDS - 1);
  expect(review).toHaveLength(1);
  expect(review[0]?.offset).toBe(0);
  expect(review[0]?.duration).toBeCloseTo(review[0]?.length ?? 0, 1);

  // Kept, it plays at once from this device while the server still works on it.
  await page.getByRole("button", { name: "Keep", exact: true }).click();
  await expect(
    page.getByText(/Getting your take ready|Waiting to check timing|Checking timing/u),
  ).toBeVisible();
  await page.getByRole("button", { name: "Play Take 2" }).click();
  const kept = (await takeStarts(page)).filter((start) => start.length < BEAT_SECONDS - 1);
  expect(kept.at(-1)?.duration).toBeCloseTo(review[0]?.length ?? 0, 1);
  await expect(page.getByRole("button", { name: "Pause Take 2" })).toBeVisible();
});
