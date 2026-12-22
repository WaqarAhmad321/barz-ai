import { expect, test, type APIRequestContext, type Page } from "@playwright/test";
import { fakeToneFile } from "./support/audio-files.js";
import { openArtistSession } from "./support/session.js";
import { API } from "./support/stack.js";
import { readyBeat, saveLyrics, songWithBeat } from "./support/takes.js";

const BPM = 90;
const CLICK_WINDOW_MS = 5;
const BAR_SECONDS = (4 * 60) / BPM;

test.use({
  viewport: { width: 1440, height: 900 },
  launchOptions: {
    args: [
      "--use-fake-ui-for-media-stream",
      "--use-fake-device-for-media-stream",
      `--use-file-for-fake-audio-capture=${fakeToneFile()}`,
    ],
  },
});

function fail(what: string): never {
  throw new Error(`${what} was not saved.`);
}

interface SavedTake {
  readonly take_number: number;
  readonly offset_ms: number;
  readonly duration_ms: number | null;
  readonly files: { readonly sync_id: string | null };
  readonly timing: { readonly start_measure: number | null; readonly latency_ms: number };
}

async function booth(page: Page, request: APIRequestContext): Promise<string> {
  const session = await openArtistSession(page.context(), request);
  await session.signIn();
  const songId = await songWithBeat(
    page.context().request,
    await readyBeat(page.context().request),
  );
  await saveLyrics(
    page.context().request,
    songId,
    Array.from({ length: 7 }, (_, index) => `punch ki line ${String(index + 1)}`),
  );
  await page.goto(`/songs/${songId}/record`);
  await expect(page.getByRole("button", { name: "Record", exact: true })).toBeEnabled({
    timeout: 30_000,
  });
  await page.keyboard.press("p");
  await expect(page.getByRole("region", { name: "Pro controls" })).toBeVisible();
  return songId;
}

async function keepTake(page: Page): Promise<void> {
  await page.getByRole("button", { name: "Keep", exact: true }).click();
  await expect(page.getByRole("region", { name: "Review" })).toHaveCount(0, { timeout: 30_000 });
}

// Read with the page's own session.
async function apiJson<T>(page: Page, path: string): Promise<T> {
  return page.evaluate<T>(`fetch("${API}${path}").then((response) => response.json())`);
}

// The song's takes once the server has processed them, oldest first.
async function savedTakes(page: Page, songId: string, count: number): Promise<SavedTake[]> {
  let takes: SavedTake[] = [];
  await expect
    .poll(
      async () => {
        const list = await apiJson<{ items: SavedTake[] }>(page, `/songs/${songId}/takes`);
        takes = list.items.toSorted((a, b) => a.take_number - b.take_number);
        return takes.filter((take) => take.files.sync_id !== null).length;
      },
      { timeout: 90_000, intervals: [1000] },
    )
    .toBe(count);
  return takes;
}

// Loudness of the saved file in short windows, read back from the server.
async function savedLevels(page: Page, take: SavedTake, windowMs: number): Promise<number[]> {
  return page.evaluate<number[]>(`(async () => {
    const file = await fetch("${API}/files/${take.files.sync_id ?? ""}");
    const context = new OfflineAudioContext(1, 1, 48000);
    const audio = await context.decodeAudioData(await file.arrayBuffer());
    const samples = audio.getChannelData(0);
    const step = Math.round((${String(windowMs)} / 1000) * audio.sampleRate);
    return Array.from({ length: Math.floor(samples.length / step) }, (_, index) => {
      const part = samples.subarray(index * step, (index + 1) * step);
      return Math.sqrt(part.reduce((sum, sample) => sum + sample * sample, 0) / step);
    });
  })()`);
}

async function punch(page: Page, from: number, to: number, preRoll: string): Promise<void> {
  const unit = page.getByRole("region", { name: "Punch in and out" });
  await unit.getByLabel("From bar").selectOption(String(from));
  await unit.getByLabel("to bar").selectOption(String(to));
  await unit.getByLabel("Pre-roll").selectOption({ label: preRoll });
  const power = unit.getByRole("switch");
  if ((await power.getAttribute("aria-checked")) !== "true") {
    await power.click();
  }
}

// The microphone hears exactly what the browser plays, so the beat's own clicks show in the saved
// file where the recorder put them. The stream exists once something has played.
async function loopTheOutputBack(page: Page): Promise<void> {
  await page.addInitScript(`
    const heard = new Map();
    const tap = (context) => {
      if (!heard.has(context)) heard.set(context, context.createMediaStreamDestination());
      return heard.get(context);
    };
    const connect = AudioNode.prototype.connect;
    AudioNode.prototype.connect = function (target, ...rest) {
      if (target instanceof AudioDestinationNode && !(this.context instanceof OfflineAudioContext)) {
        connect.call(this, tap(this.context));
      }
      return connect.call(this, target, ...rest);
    };
    navigator.mediaDevices.getUserMedia = async () => [...heard.values()][0].stream.clone();
  `);
}

async function playOnce(page: Page): Promise<void> {
  await page.getByRole("button", { name: "Play", exact: true }).click();
  await page.getByRole("button", { name: "Pause", exact: true }).click();
}

// When each click starts in a saved take, in milliseconds.
async function clickTimes(page: Page, take: SavedTake): Promise<number[]> {
  const levels = await savedLevels(page, take, CLICK_WINDOW_MS);
  const loud = Math.max(...levels) / 4;
  return levels.flatMap((level, index) =>
    level > loud && (levels[index - 1] ?? 0) <= loud ? [index * CLICK_WINDOW_MS] : [],
  );
}

test("E2E-REC-08 a punched take records only its bars and lands on them", async ({
  page,
  request,
}) => {
  test.setTimeout(180_000);
  await loopTheOutputBack(page);
  const songId = await booth(page, request);
  await playOnce(page);

  await punch(page, 3, 4, "1 bar");
  const stage = page.getByRole("region", { name: "Booth" });
  await expect(stage.getByText("Main · next is Take 1 · bars 3–4")).toBeVisible();
  await page.keyboard.press("r");
  await expect(stage.getByText("Pre-roll: come in on bar 3.")).toBeVisible();
  await expect(stage.getByText("Recording bars 3–4. Stops by itself.")).toBeVisible();
  // Nobody presses stop.
  await expect(page.getByRole("region", { name: "Review" })).toBeVisible({ timeout: 15_000 });
  await keepTake(page);

  const [take] = await savedTakes(page, songId, 1);
  if (take === undefined) throw new Error("No take was saved.");
  const song = await apiJson<{ beat: { id: string } }>(page, `/songs/${songId}`);
  const analysis = await apiJson<{ analysis: { grid: { downbeats_ms: number[] } } }>(
    page,
    `/beats/${song.beat.id}/analysis`,
  );
  const downbeats = analysis.analysis.grid.downbeats_ms;
  expect(take.timing.start_measure).toBe(3);
  expect(Math.abs(take.offset_ms - (downbeats[2] ?? 0))).toBeLessThanOrEqual(1);
  expect(Math.abs((take.duration_ms ?? 0) - 2 * BAR_SECONDS * 1000)).toBeLessThan(30);

  // This loopback has almost no delay, so its clicks sit early by the round trip the recorder
  // allowed for: the second beat of bar 3 is at one beat less that latency.
  const onsets = await clickTimes(page, take);
  expect(onsets.length).toBeGreaterThanOrEqual(7);
  const secondBeat = (60 / BPM) * 1000 - take.timing.latency_ms;
  expect(Math.min(...onsets.map((onset) => Math.abs(onset - secondBeat)))).toBeLessThan(35);

  // Stopping in the pre-roll leaves nothing to review.
  await page.keyboard.press("r");
  await expect(stage.getByText("Pre-roll: come in on bar 3.")).toBeVisible();
  await page.keyboard.press("r");
  await expect(page.getByRole("button", { name: "Record", exact: true })).toBeEnabled();
  await expect(page.getByRole("region", { name: "Review" })).toHaveCount(0);
});

// Everything on its way to the headphones, as one peak over the last moments.
async function meterTheHeadphones(page: Page): Promise<void> {
  await page.addInitScript(`
    const connect = AudioNode.prototype.connect;
    AudioNode.prototype.connect = function (target, ...rest) {
      if (target instanceof AudioDestinationNode && !(this.context instanceof OfflineAudioContext)) {
        if (window.heard === undefined) {
          window.heard = this.context.createAnalyser();
          window.heard.fftSize = 32768;
        }
        connect.call(this, window.heard);
      }
      return connect.call(this, target, ...rest);
    };
  `);
}

async function heardPeak(page: Page): Promise<number> {
  await page.waitForTimeout(1200);
  return page.evaluate<number>(`(() => {
    const samples = new Float32Array(window.heard.fftSize);
    window.heard.getFloatTimeDomainData(samples);
    return samples.reduce((peak, sample) => Math.max(peak, Math.abs(sample)), 0);
  })()`);
}

test("E2E-REC-09 the headphone mix is heard and never recorded", async ({ page, request }) => {
  test.setTimeout(180_000);
  await meterTheHeadphones(page);
  const songId = await booth(page, request);
  const unit = page.getByRole("region", { name: "Headphones" });
  await page.getByRole("button", { name: "Use my microphone" }).click();
  await expect(page.getByTestId("input-facts")).toContainText("kHz");

  // The microphone hears a tone; it reaches the headphones only with Hear myself on.
  expect(await heardPeak(page)).toBeLessThan(0.001);
  await unit.getByRole("switch", { name: "Hear myself" }).click();
  const dry = await heardPeak(page);
  expect(dry).toBeGreaterThan(0.02);
  await unit.getByRole("slider", { name: "My voice in the headphones" }).press("End");
  expect(20 * Math.log10((await heardPeak(page)) / dry)).toBeCloseTo(6, 0);
  await unit.getByRole("slider", { name: "Reverb in the headphones" }).press("End");

  // Beat and click off: only the voice is left while the take runs.
  await unit.getByRole("slider", { name: "Beat in the headphones" }).press("Home");
  await unit.getByRole("slider", { name: "Click in the headphones" }).press("Home");
  await page.keyboard.press("r");
  await expect(page.getByRole("region", { name: "Recording" })).toBeVisible();
  await page.waitForTimeout(5000);
  await page.keyboard.press("r");
  await unit.getByRole("switch", { name: "Hear myself" }).click();
  await keepTake(page);

  // The tone has half a second of silence in every second; the monitor's reverb would fill it.
  const [take] = await savedTakes(page, songId, 1);
  if (take === undefined) throw new Error("No take was saved.");
  const levels = (await savedLevels(page, take, 50)).toSorted((a, b) => a - b);
  const quietest = levels[Math.floor(levels.length * 0.3)] ?? 1;
  const loudest = levels[Math.floor(levels.length * 0.9)] ?? 0;
  expect(loudest).toBeGreaterThan(0.02);
  expect(quietest).toBeLessThan(0.0005);

  // The levels come back after a reload; hearing yourself does not.
  await page.reload();
  await expect(unit.getByRole("slider", { name: "Beat in the headphones" })).toHaveAttribute(
    "aria-valuetext",
    "Off",
  );
  await expect(unit.getByRole("switch", { name: "Hear myself" })).not.toBeChecked();
});

test("E2E-REC-10 input gain and voice processing are what the take is recorded with", async ({
  page,
  request,
}) => {
  test.setTimeout(180_000);
  const songId = await booth(page, request);
  const unit = page.getByRole("region", { name: "Input", exact: true });
  await page.getByRole("button", { name: "Use my microphone" }).click();
  await expect(unit.getByTestId("input-facts")).toHaveText(
    /^\d+(\.\d+)? kHz · (mono|2 channels, saved as mono) · round trip \d+ ms estimated · .+/u,
  );

  const record = async (keys: readonly string[]) => {
    for (const key of keys) {
      await unit.getByRole("slider", { name: "Input gain" }).press(key);
    }
    await expect(page.getByRole("button", { name: "Record", exact: true })).toBeEnabled();
    await page.keyboard.press("r");
    await expect(page.getByRole("region", { name: "Recording" })).toBeVisible();
    await page.waitForTimeout(4500);
    await page.keyboard.press("r");
    await keepTake(page);
  };
  await record([]);
  await record(Array.from({ length: 6 }, () => "ArrowUp"));
  await expect(unit.getByText("+6 dB is recorded into the take")).toBeVisible();

  const takes = await savedTakes(page, songId, 2);
  const loudness: number[] = [];
  for (const take of takes) {
    const levels = (await savedLevels(page, take, 20)).toSorted((a, b) => a - b);
    loudness.push(levels[Math.floor(levels.length * 0.9)] ?? 0);
  }
  const change = 20 * Math.log10((loudness[1] ?? 0) / (loudness[0] ?? 1));
  expect(Math.abs(change - 6)).toBeLessThan(0.1);

  // A tone at −20 dBFS turned up 24 dB is over full scale; the light stays on until pressed.
  await unit.getByRole("slider", { name: "Input gain" }).press("End");
  await expect(unit.getByText("Clipped: turn down")).toBeVisible();
  await unit.getByRole("slider", { name: "Input gain" }).press("Home");
  await page.waitForTimeout(500);
  await expect(unit.getByText("Clipped: turn down")).toBeVisible();
  await unit.getByRole("button", { name: /Clear clip/u }).click();
  await expect(unit.getByText("Clipped: turn down")).toHaveCount(0);

  // The switch asks the browser for a new stream; the word on it is what the browser gave.
  const noise = unit.getByRole("button", { name: /^Noise cut/u });
  await expect(noise).toHaveAttribute("aria-pressed", "false");
  await expect(noise).toHaveText(/off$/u);
  await noise.click();
  await expect(noise).toHaveAttribute("aria-pressed", "true");
  await expect(noise).toHaveText(/on$/u);
});

test("E2E-REC-11 a loop keeps each pass as its own take on the same bar", async ({
  page,
  request,
}) => {
  test.setTimeout(180_000);
  await loopTheOutputBack(page);
  const songId = await booth(page, request);
  await playOnce(page);
  await punch(page, 3, 4, "1 bar");
  await page.getByRole("button", { name: "Loop recording" }).click();
  await page.keyboard.press("r");
  const recording = page.getByRole("region", { name: "Recording" });
  await expect(recording.getByText("Pass 1 of bars 3–4. Space or R ends.")).toBeVisible({
    timeout: 30_000,
  });
  await expect(recording.getByText("Pass 3 of bars 3–4. Space or R ends.")).toBeVisible({
    timeout: 25_000,
  });
  // The third pass has only begun: it is not worth a take.
  await page.waitForTimeout(300);
  await page.keyboard.press("r");
  const review = page.getByRole("region", { name: "Review" });
  await expect(review.getByText(/^Recorded 2 passes/u)).toBeVisible();
  await review.getByRole("button", { name: "Pass 1", exact: true }).click();
  await review.getByRole("button", { name: "Play over the beat" }).click();
  await expect(review.getByRole("button", { name: "Pause" })).toBeVisible();
  await review.getByRole("button", { name: "Keep all 2" }).click();
  await expect(review).toHaveCount(0, { timeout: 30_000 });

  const takes = await savedTakes(page, songId, 2);
  expect(takes.map((take) => take.timing.start_measure)).toEqual([3, 3]);
  expect(takes[0]?.offset_ms).toBe(takes[1]?.offset_ms);
  for (const take of takes) {
    expect(Math.abs((take.duration_ms ?? 0) - 2 * BAR_SECONDS * 1000)).toBeLessThan(30);
  }
  // The beat comes round at the same place in both, so the passes line up with it and each other.
  const [first, second] = [
    await clickTimes(page, takes[0] ?? fail("take 1")),
    await clickTimes(page, takes[1] ?? fail("take 2")),
  ];
  expect(first.length).toBeGreaterThanOrEqual(7);
  for (const [index, at] of first.slice(0, 7).entries()) {
    expect(Math.abs(at - (second[index] ?? 0))).toBeLessThanOrEqual(2 * CLICK_WINDOW_MS);
  }
  // Nothing is left behind to be offered back as an unsaved recording.
  await page.reload();
  await expect(page.getByRole("button", { name: "Record", exact: true })).toBeEnabled({
    timeout: 30_000,
  });
  await expect(page.getByText(/unsaved/iu)).toHaveCount(0);
});
