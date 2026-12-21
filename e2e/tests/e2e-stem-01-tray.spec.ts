import { expect, test, type Page } from "@playwright/test";
import { songLike, voiceLike } from "./support/audio-files.js";
import { openArtistSession } from "./support/session.js";
import { signedInWithSong } from "./support/songs.js";
import { analysedTake, readyBeat, songWithBeat } from "./support/takes.js";

// The real splitter (Demucs on the CPU) runs in the e2e audio service; a short clip keeps each
// split to well under a minute, and a slow machine still gets two.
const SPLIT_TIMEOUT_MS = 120_000;
const STEMS = ["Vocals", "Drums", "Bass", "Other"] as const;

async function waitForStems(page: Page): Promise<void> {
  await expect(page.getByTestId("split-progress")).toBeVisible();
  await page
    .getByRole("button", { name: "Open the stems", exact: true })
    .click({ timeout: SPLIT_TIMEOUT_MS });
  await expect(page.getByRole("heading", { level: 1 })).toHaveText("Har awaaz alag suno.");
}

test("E2E-STEM-01 split a song, play its stems, make a beat, study the flow and delete it", async ({
  page,
  context,
  request,
}) => {
  test.setTimeout(300_000);
  const song = await signedInWithSong(page, context, request, "Stems song");
  await page.goto(`/songs/${song.id}/stems`);
  await expect(page.getByRole("heading", { level: 1 })).toHaveText("Gaana chaar hisson mein todo.");
  await expect(page.getByRole("note")).toContainText("Only split songs you have the rights");
  await expect(page.getByText(/up to 120 MB and 6 minutes/u)).toBeVisible();

  await page.getByLabel("Song to split").setInputFiles({
    name: "chai-shift.wav",
    mimeType: "audio/wav",
    buffer: songLike(8),
  });
  await expect(page.getByRole("heading", { level: 1 })).toHaveText("Stems ban rahe hain.");
  const progress = page.getByTestId("split-progress");
  await expect(progress.getByRole("list")).toContainText("Separating the four stems");
  await expect(page.getByRole("button", { name: "Choose a song" })).toBeDisabled();
  await waitForStems(page);

  // Four stems, each drawn from its peaks file.
  const stems = page.getByRole("list", { name: "Stems" });
  for (const name of ["vocals", "drums", "bass", "other"]) {
    await expect(stems.getByTestId(`stem-${name}`).locator("canvas").first()).toBeVisible({
      timeout: 30_000,
    });
  }

  // The stems join the timeline as lanes, on the same mute and solo as the tray.
  await page.getByRole("button", { name: /^Timeline/u }).click();
  const lanes = page.getByRole("region", { name: "Timeline" }).getByTestId("timeline-lanes");
  for (const name of STEMS) {
    await expect(lanes.getByText(name, { exact: true })).toBeVisible();
  }
  await expect(lanes.getByTestId("stem-clip")).toHaveCount(4);

  await page.getByRole("button", { name: "Play", exact: true }).click();
  await expect(page.getByRole("button", { name: "Pause", exact: true })).toBeVisible({
    timeout: 30_000,
  });
  await stems.getByRole("button", { name: "Solo Vocals" }).click();
  await expect(stems.getByTestId("stem-vocals")).toHaveAttribute("data-audible", "true");
  await expect(stems.getByTestId("stem-drums")).toHaveAttribute("data-audible", "false");
  await expect(lanes.getByTestId("lane-stem-drums")).toHaveAttribute("data-audible", "false");
  await expect(lanes.getByRole("button", { name: "Solo Vocals" })).toHaveAttribute(
    "aria-pressed",
    "true",
  );
  await stems.getByRole("button", { name: "Solo Vocals" }).click();
  await lanes.getByRole("button", { name: "Mute Drums" }).click();
  await expect(stems.getByTestId("stem-drums")).toHaveAttribute("data-audible", "false");
  await expect(stems.getByTestId("stem-bass")).toHaveAttribute("data-audible", "true");
  await page.getByRole("button", { name: "Pause", exact: true }).click();

  await page.getByRole("button", { name: "Study the flow" }).click();
  const flow = page.getByRole("definition").first();
  await expect(flow).toHaveText(/\d+\.\d BPM, from the (drums|vocal)/u);

  await page.getByRole("button", { name: "Instrumental → beat library" }).click();
  const beatLink = page.getByRole("link", { name: "Open the beat" });
  await expect(beatLink).toBeVisible({ timeout: 90_000 });
  await expect(page.getByRole("button", { name: "Instrumental → beat library" })).toBeDisabled();
  await page.goto("/beats");
  await expect(page.getByText("chai-shift (instrumental)").first()).toBeVisible({
    timeout: 30_000,
  });

  await page.goto(`/songs/${song.id}/stems`);
  const row = page.getByTestId("split-row").filter({ hasText: "chai-shift" });
  await expect(row).toContainText("4 stems");
  await row.getByRole("button", { name: "Delete the split “chai-shift”" }).click();
  await page.getByRole("button", { name: "Delete the stems" }).click();
  await expect(page.getByTestId("split-row")).toHaveCount(0);
  await expect(page.getByText("Optional · split a song or one of your takes")).toBeVisible();
});

test("E2E-STEM-02 clean a take: its vocal stem becomes a new take beside the original", async ({
  page,
  context,
  request,
}) => {
  test.setTimeout(420_000);
  const session = await openArtistSession(context, request);
  await session.signIn();
  const beatId = await readyBeat(context.request);
  const songId = await songWithBeat(context.request, beatId);
  await analysedTake(context.request, songId, beatId, voiceLike(8));

  await page.goto(`/songs/${songId}/stems`);
  await expect(page.getByLabel("Take to split")).toContainText("Take 1");
  await page.getByRole("button", { name: "Split this take" }).click();
  // A split of this song's take drives the rail's Stems step.
  const rail = page.getByRole("navigation", { name: "Song" });
  await expect(rail).toContainText("Splitting");
  await waitForStems(page);
  await expect(rail).toContainText("4 stems", { timeout: 15_000 });
  await expect(page.getByText("Take 1 of this song").first()).toBeVisible();

  await page.getByRole("button", { name: "Clean my take" }).click();
  const cleaned = page.getByRole("link", { name: "Open the cleaned take" });
  await expect(cleaned).toBeVisible({ timeout: 90_000 });
  await cleaned.click();
  await expect(page.getByText(/Take 1 \(cleaned\)/u).first()).toBeVisible({ timeout: 30_000 });
  await page.goto(`/songs/${songId}/record`);
  await expect(page.getByRole("link", { name: "Take 1", exact: true })).toBeVisible();
});
