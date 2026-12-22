import { expect, test } from "@playwright/test";
import { openArtistSession } from "./support/session.js";
import { signedInWithSong } from "./support/songs.js";

const SAMPLE_RATE = 44_100;
const SECONDS = 20;
const CLICK_SECONDS = 0.02;

// A mono 16-bit WAV with a click every beat at the given tempo, accented every fourth beat.
function clickWav(bpm: number): Buffer {
  const frames = SAMPLE_RATE * SECONDS;
  const data = Buffer.alloc(frames * 2);
  const period = Math.round((60 / bpm) * SAMPLE_RATE);
  const clickFrames = Math.round(CLICK_SECONDS * SAMPLE_RATE);
  for (let start = 0, beat = 0; start < frames; start += period, beat += 1) {
    const level = beat % 4 === 0 ? 0.9 : 0.5;
    for (let offset = 0; offset < clickFrames && start + offset < frames; offset += 1) {
      const sample =
        level * (1 - offset / clickFrames) * Math.sin((2 * Math.PI * 1500 * offset) / SAMPLE_RATE);
      data.writeInt16LE(Math.round(sample * 32_767), (start + offset) * 2);
    }
  }
  const header = Buffer.alloc(44);
  header.write("RIFF", 0, "ascii");
  header.writeUInt32LE(36 + data.length, 4);
  header.write("WAVE", 8, "ascii");
  header.write("fmt ", 12, "ascii");
  header.writeUInt32LE(16, 16);
  header.writeUInt16LE(1, 20);
  header.writeUInt16LE(1, 22);
  header.writeUInt32LE(SAMPLE_RATE, 24);
  header.writeUInt32LE(SAMPLE_RATE * 2, 28);
  header.writeUInt16LE(2, 32);
  header.writeUInt16LE(16, 34);
  header.write("data", 36, "ascii");
  header.writeUInt32LE(data.length, 40);
  return Buffer.concat([header, data]);
}

test("E2E-BEAT-01 upload a beat, confirm its tempo, tag it, find it and delete it", async ({
  page,
  context,
  request,
}) => {
  test.setTimeout(120_000);
  const session = await openArtistSession(context, request);
  await session.signIn();
  await page.goto("/beats");
  await expect(page.getByText("Upload your first beat", { exact: true })).toBeVisible();

  await page.getByLabel("Choose beat files").setInputFiles({
    name: "click-90.wav",
    mimeType: "audio/wav",
    buffer: clickWav(90),
  });
  const card = page.getByRole("article", { name: "click-90" });
  await expect(card.getByText(/~9\d(\.\d)? BPM/u)).toBeVisible({ timeout: 90_000 });

  await card.getByRole("link", { name: "click-90" }).click();
  await expect(page.getByRole("heading", { name: "click-90", level: 1 })).toBeVisible();
  const tempo = page.getByRole("region", { name: "Tempo" });
  await expect(tempo.getByText(/9\d(\.\d)? BPM/u).first()).toBeVisible();
  await tempo.getByLabel("BPM").fill("90");
  await tempo.getByRole("button", { name: "×2" }).click();
  await expect(tempo.getByLabel("BPM")).toHaveValue("180");
  await tempo.getByRole("button", { name: "Confirm" }).click();
  await expect(tempo.getByText("You confirmed 180.")).toBeVisible();

  const tags = page.getByRole("region", { name: "Tags" });
  await tags.getByLabel("Add a tag").fill("Late Night");
  await tags.getByRole("button", { name: "Add" }).click();
  await expect(tags.getByRole("button", { name: "Remove tag late night" })).toBeVisible();

  await page.getByRole("link", { name: "All beats" }).click();
  await page.getByLabel("Search").fill("late night");
  await expect(page).toHaveURL(/q=late\+night|q=late%20night/u);
  await expect(
    page.getByRole("article", { name: "click-90" }).getByText("180 BPM ✓"),
  ).toBeVisible();
  await page.getByLabel("Search").fill("nothing like this");
  await expect(page.getByText("No beats match", { exact: true })).toBeVisible();

  await page.goto("/beats");
  await page
    .getByRole("article", { name: "click-90" })
    .getByRole("link", { name: "click-90" })
    .click();
  await page.getByRole("button", { name: "Delete" }).click();
  await expect(page.getByText("Upload your first beat", { exact: true })).toBeVisible();
});

test("E2E-BEAT-02 the Beat step uploads a beat into the song, plays it and confirms its tempo", async ({
  page,
  context,
  request,
}) => {
  test.setTimeout(150_000);
  const song = await signedInWithSong(page, context, request);
  await page.goto(`/songs/${song.id}/beat`);
  const rail = page.getByRole("navigation", { name: "Song" });
  await expect(
    rail.getByRole("link", { name: /^Beat\W+not started\W+No beat yet$/u }),
  ).toBeVisible();

  await page.getByLabel("Choose a beat file").setInputFiles({
    name: "step-90.wav",
    mimeType: "audio/wav",
    buffer: clickWav(90),
  });
  const beat = page.getByRole("region", { name: "This song's beat" });
  await expect(beat.getByRole("heading", { name: "step-90" })).toBeVisible({ timeout: 60_000 });
  await beat.getByRole("button", { name: "Play", exact: true }).click();
  await expect(beat.getByRole("button", { name: "Pause", exact: true })).toBeVisible();
  await beat.getByRole("button", { name: "Pause", exact: true }).click();

  const tempo = beat.getByRole("region", { name: "Tempo" });
  await expect(tempo.getByText(/^Detected 9\d|^About 9\d/u)).toBeVisible({ timeout: 60_000 });
  await tempo.getByLabel("BPM").fill("90");
  await tempo.getByRole("button", { name: "Confirm" }).click();
  await expect(rail.getByRole("link", { name: /^Beat\W+done\W+90 BPM, step-90$/u })).toBeVisible({
    timeout: 15_000,
  });

  await beat.getByRole("button", { name: "Remove from this song" }).click();
  await expect(beat).toHaveCount(0);
  await expect(page.getByRole("link", { name: "Record without a beat" })).toBeVisible();
});
