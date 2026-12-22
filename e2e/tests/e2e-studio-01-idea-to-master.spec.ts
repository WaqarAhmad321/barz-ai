import { expect, test, type Page } from "@playwright/test";
import { fakeMicrophoneFile } from "./support/audio-files.js";
import { axeViolations } from "./support/axe.js";
import { bar, waitForSaved } from "./support/songs.js";
import { openArtistSession } from "./support/session.js";
import { API } from "./support/stack.js";
import { readyBeat } from "./support/takes.js";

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

const JOB_TIMEOUT_MS = 120_000;
// Long enough for the flow study to find a steady pulse in the fake microphone's voice.
const TAKE_MS = 8000;
const IDEA = "raat ki shift, chai aur sapne";
const MORE_BARS = Array.from({ length: 15 }, (_, index) => `shift ki line ${String(index + 2)}`);

// The newest take's analysis status, from the song's takes page.
function newestAnalysis(body: unknown): unknown {
  const items: unknown =
    typeof body === "object" && body !== null ? Reflect.get(body, "items") : null;
  const first: unknown = Array.isArray(items) ? (items[0] as unknown) : null;
  const analysis: unknown =
    typeof first === "object" && first !== null ? Reflect.get(first, "analysis") : null;
  return typeof analysis === "object" && analysis !== null ? Reflect.get(analysis, "status") : null;
}

function nextButton(page: Page) {
  return page.locator("[data-next-row]");
}

async function expectNext(page: Page, row: string, name: string): Promise<void> {
  await expect(nextButton(page)).toHaveAttribute("data-next-row", row, { timeout: 15_000 });
  await expect(nextButton(page)).toHaveAccessibleName(name);
}

test("E2E-STUDIO-01 idea to a finished master on the studio shell, led by the Next button", async ({
  page,
  context,
  request,
}) => {
  test.setTimeout(300_000);
  const session = await openArtistSession(context, request);
  await session.signIn();
  await readyBeat(context.request);
  const rail = page.getByRole("navigation", { name: "Song" });
  const step = (name: string, status: RegExp) =>
    rail.getByRole(name === "Idea" ? "button" : "link", { name: status });

  // Idea: the home page starts a song from one line, and the brief opens with it.
  await page.goto("/");
  await page.getByLabel("What's on your mind?").fill(IDEA);
  await page.getByRole("button", { name: "Start writing" }).click();
  await expect(page).toHaveURL(/\/songs\/[0-9a-f]{24}\/write$/u);
  const songId = /songs\/([0-9a-f]{24})/u.exec(page.url())?.[1] ?? "";
  await expect(page.getByLabel("What's this song about?")).toHaveValue(IDEA);
  await page.keyboard.press("Escape");
  await expect(step("Idea", /^Idea\W+done\W+Brief written$/u)).toBeVisible();
  await expect(step("Write", /^Write\W+not started\W+No bars yet$/u)).toHaveAttribute(
    "aria-current",
    "step",
  );

  // Write: Next opens the co-writer; the writer loop's verse is accepted into the song.
  await expectNext(page, "2b", "Write with the co-writer");
  await nextButton(page).click();
  await page
    .getByRole("toolbar", { name: "Co-writer tools" })
    .getByRole("button", { name: "Verse" })
    .click();
  await page
    .getByRole("form", { name: "Verse options" })
    .getByRole("button", { name: "Run" })
    .click();
  const tray = page.getByRole("dialog", { name: "Verse suggestion" });
  await expect(tray.getByText("Winner")).toBeVisible({ timeout: 30_000 });
  await tray.getByRole("button", { name: "Accept", exact: true }).click();
  await expect(tray).toBeHidden();
  await expect(step("Write", /^Write\W+started\W+1 of 16 bars$/u)).toBeVisible({
    timeout: 15_000,
  });
  // The stub's verse is one bar; the artist writes the rest of the sixteen.
  await bar(page, 1).click();
  await page.keyboard.press("End");
  for (const line of MORE_BARS) {
    await page.keyboard.press("Enter");
    await page.keyboard.insertText(line);
  }
  await waitForSaved(page);
  await expect(step("Write", /^Write\W+done\W+16 bars$/u)).toBeVisible({ timeout: 15_000 });

  // Beat: Next goes to the Beat step, where a beat from the library becomes the song's.
  await expectNext(page, "3", "Next: Beat");
  await nextButton(page).click();
  await expect(page).toHaveURL(`/songs/${songId}/beat`);
  await expect(step("Beat", /^Beat\W+not started\W+No beat yet$/u)).toHaveAttribute(
    "aria-current",
    "step",
  );
  await expect(page.getByRole("link", { name: "Record without a beat" })).toBeVisible();
  await expectNext(page, "3b", "Pick a beat");
  await page.getByRole("tab", { name: /Library|All beats/u }).click();
  await page.getByRole("button", { name: "Use this beat" }).first().click();
  await expect(page.getByRole("button", { name: "In use" })).toBeVisible();
  await expect(step("Beat", /^Beat\W+done\W+\d+ BPM, rec-beat$/u)).toBeVisible({
    timeout: 15_000,
  });
  await expect(
    page.getByRole("region", { name: "This song's beat" }).getByRole("button", { name: "Confirm" }),
  ).toBeVisible();

  // Record: Next goes to the booth, then names the take; a take is kept as the main.
  await expectNext(page, "4", "Next: Record");
  await nextButton(page).click();
  await expect(page).toHaveURL(`/songs/${songId}/record`);
  await expectNext(page, "4b", "Record a take");
  await nextButton(page).click();
  await page.getByRole("button", { name: "Use my microphone" }).click();
  await page.getByRole("button", { name: "Count-in" }).click();
  const record = page.getByRole("button", { name: "Record", exact: true });
  await expect(record).toBeEnabled({ timeout: 30_000 });
  await record.click();
  await page.waitForTimeout(TAKE_MS);
  await page.getByRole("button", { name: "Stop recording" }).last().click();
  await page.getByRole("button", { name: "Keep", exact: true }).click();
  await expect(step("Record", /^Record\W+done\W+Main take kept$/u)).toBeVisible({
    timeout: 30_000,
  });
  await expect
    .poll(
      async () =>
        newestAnalysis(await (await context.request.get(`${API}/songs/${songId}/takes`)).json()),
      { timeout: JOB_TIMEOUT_MS, intervals: [2000] },
    )
    .toBe("ready");

  // Stems (optional, so Next never asks): split the take and study its flow.
  await expectNext(page, "5", "Next: Mix");
  await step("Stems", /^Stems/u).click();
  await expect(page).toHaveURL(`/songs/${songId}/stems`);
  await expect(page.getByLabel("Take to split")).toContainText("Take 1");
  await page.getByRole("button", { name: "Split this take" }).click();
  await expect(step("Stems", /Splitting$/u)).toBeVisible();
  await page
    .getByRole("button", { name: "Open the stems", exact: true })
    .click({ timeout: JOB_TIMEOUT_MS });
  await expect(page.getByRole("heading", { level: 1 })).toHaveText("Har awaaz alag suno.");
  await expect(step("Stems", /^Stems\W+done\W+4 stems$/u)).toBeVisible({ timeout: 15_000 });
  await page.getByRole("button", { name: "Study the flow" }).click();
  await expect(page.getByRole("definition").first()).toHaveText(/\d+\.\d BPM, from the/u);
  expect(await axeViolations(page, "stems with a split")).toEqual([]);

  // Mix: Next goes to the Mix step, creates the mix from the take, then renders it.
  await expectNext(page, "5", "Next: Mix");
  await nextButton(page).click();
  await expect(page).toHaveURL(`/songs/${songId}/mix`);
  await expectNext(page, "5a", "Create the mix");
  await nextButton(page).click();
  await expect(
    page.getByRole("region", { name: "Console" }).getByRole("region", { name: "Main strip" }),
  ).toBeVisible({ timeout: 30_000 });
  await expectNext(page, "5b", "Render the mix");
  await nextButton(page).click();
  await expect(page.getByText("Mix rendered. Before and after are ready.")).toBeVisible({
    timeout: JOB_TIMEOUT_MS,
  });
  await expect(step("Mix", /^Mix\W+done\W+Mixed$/u)).toBeVisible({ timeout: 15_000 });

  // Release: Next goes to the master page, then masters the song; the WAV exports.
  await expectNext(page, "6", "Next: Master");
  await nextButton(page).click();
  await expect(page).toHaveURL(`/songs/${songId}/release`);
  await expectNext(page, "6b", "Master the song");
  await nextButton(page).click();
  const loudness = page.getByRole("region", { name: "Master" }).getByRole("region", {
    name: "Loudness",
  });
  await expect(loudness).toBeVisible({ timeout: JOB_TIMEOUT_MS });
  await expect(step("Release", /^Release\W+done\W+Mastered$/u)).toBeVisible({ timeout: 15_000 });
  const wav = page
    .getByRole("region", { name: "Export" })
    .getByRole("link", { name: "Download WAV" });
  const [file] = await Promise.all([page.waitForEvent("download"), wav.click()]);
  expect(file.suggestedFilename()).toMatch(/\(Master\)\.wav$/u);
  expect(await axeViolations(page, "release with a master")).toEqual([]);

  // Finish: Next marks the song finished, and then only offers to listen.
  await expectNext(page, "7", "Mark as finished");
  await nextButton(page).click();
  await expect(page.getByText("This song is finished.")).toBeVisible();
  await expect(step("Release", /^Release\W+done\W+Finished$/u)).toBeVisible();
  await expectNext(page, "8", "Listen to the master");
});
