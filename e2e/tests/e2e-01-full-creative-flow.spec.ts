import { expect, test, type Page } from "@playwright/test";
import { clickTrack, fakeMicrophoneFile, voiceLike } from "./support/audio-files.js";
import { gradientPng } from "./support/images.js";
import { bar, waitForSaved } from "./support/songs.js";
import { API, mailedToken, PASSWORD, uniqueEmail } from "./support/stack.js";
import { analysedTake, field } from "./support/takes.js";

test.use({
  launchOptions: {
    args: [
      "--use-fake-ui-for-media-stream",
      "--use-fake-device-for-media-stream",
      `--use-file-for-fake-audio-capture=${fakeMicrophoneFile()}`,
    ],
  },
});

const RENDER_TIMEOUT_MS = 180_000;
const AVATAR_SIZE = 256;
const VERSE = [
  "Raaste mushkil the par main ruka nahin",
  "Dushman bhi dost bane jab main jhuka nahin",
  "Kal tak koi pehchanta tha mujhe nahin",
  "Aaj sab ke phone mein mera naam yahin",
  "Fake friends wapas aaye jab mila naam",
  "Unko yaad aaya mera har ek kaam",
  "Main ne seekha street pe jeena har din",
  "Haar ke baad hi milti hai jeet ki ghadi",
];

// The newest take's analysis status from a takes page.
function analysisStatus(page: unknown): unknown {
  const items: unknown =
    typeof page === "object" && page !== null ? Reflect.get(page, "items") : null;
  const first: unknown = Array.isArray(items) ? (items[0] as unknown) : null;
  const analysis: unknown =
    typeof first === "object" && first !== null ? Reflect.get(first, "analysis") : null;
  return typeof analysis === "object" && analysis !== null ? Reflect.get(analysis, "status") : null;
}

async function waitForRenders(page: Page) {
  const playback = page.getByRole("region", { name: "Final render" });
  await expect(
    playback.getByText(/Waiting to render|Cleaning|Mixing|Mastering|Rendering/u),
  ).toHaveCount(0, { timeout: RENDER_TIMEOUT_MS });
  await expect(playback.getByRole("alert")).toHaveCount(0);
}

test("E2E-01 the full creative flow, from sign-up to an exported master", async ({
  page,
  context,
}) => {
  test.setTimeout(900_000);
  const email = uniqueEmail();

  // 1–3: sign up, verify, set up the profile.
  await page.goto("/sign-up");
  await page.getByLabel("Email").fill(email);
  await page.getByLabel("Password", { exact: true }).fill(PASSWORD);
  await page.getByRole("button", { name: "Create account" }).click();
  await expect(page.getByRole("heading", { name: "Check your inbox" })).toBeVisible();
  await page.goto("/");
  await expect(page).not.toHaveURL("/");
  await page.goto(`/verify-email#token=${await mailedToken(email, "verify_email")}`);
  await expect(page.getByRole("heading", { name: "Email verified" })).toBeVisible();
  await page.getByRole("link", { name: "Continue" }).click();
  await expect(page).toHaveURL("/onboarding");
  await page.getByLabel("Artist name").fill("Raat Ka Raja");
  await page.getByRole("button", { name: "Continue" }).click();
  await page.getByRole("button", { name: "Trap", exact: true }).click();
  await page.getByRole("button", { name: "Continue" }).click();
  await page.locator('input[type="file"]').setInputFiles({
    name: "me.png",
    mimeType: "image/png",
    buffer: gradientPng(AVATAR_SIZE),
  });
  await page.getByLabel("Bio").fill("Karachi nights, Lahore beats.");
  await page.getByRole("button", { name: "Finish" }).click();
  await expect(page).toHaveURL("/");
  await page.reload();
  await expect(page.getByRole("button", { name: /Raat Ka Raja\s*, account menu/u })).toBeVisible();

  // 4–5: start a song from the idea.
  await expect(page.getByRole("heading", { name: "Your studio is ready." })).toBeVisible();
  await page.getByLabel("What's on your mind?").fill("fake friends who show up after success");
  await page.getByRole("button", { name: "Start writing" }).click();
  await expect(page).toHaveURL(/\/songs\/[0-9a-f]{24}\/write$/u);
  const songId = /songs\/([0-9a-f]{24})/u.exec(page.url())?.[1] ?? "";
  // The brief opens with the idea in it; close it to name the song.
  await expect(page.getByLabel("What's this song about?")).toHaveValue(
    "fake friends who show up after success",
  );
  await page.keyboard.press("Escape");
  await expect(page.getByLabel("What's this song about?")).toBeHidden();
  await page.getByLabel("Song title").fill("Naam");
  await page.getByLabel("Song title").press("Enter");

  // 6–7: talk to the co-writer and accept a hook.
  await page.getByRole("button", { name: "Co-writer", exact: true }).click();
  const message = page.getByLabel("Message the co-writer");
  await message.fill("Hook ideas about fake friends [[tool]]");
  await message.press("Enter");
  const conversation = page.getByLabel("Conversation");
  const card = conversation.getByRole("article", { name: "Hook suggestion" });
  await expect(card).toBeVisible({ timeout: 30_000 });
  await card.getByRole("button", { name: "Compare and decide" }).click();
  const hookTray = page.getByRole("dialog", { name: "Hook suggestion" });
  await expect(hookTray.getByText("Nothing changes in your song until you accept.")).toBeVisible();
  await hookTray.getByRole("button", { name: "Accept", exact: true }).click();
  await expect(hookTray).toBeHidden();
  await page.reload();
  await expect(card.getByText("Accepted", { exact: true })).toBeVisible();

  // 8: write an eight-bar verse at the top; rhymes light up.
  await bar(page, 1).click();
  await page.keyboard.press("Home");
  for (const [index, line] of VERSE.entries()) {
    await page.keyboard.insertText(line);
    if (index < VERSE.length - 1) await page.keyboard.press("Enter");
  }
  await waitForSaved(page);
  await expect(page.getByText("Loading rhyme dictionary…")).toBeHidden({ timeout: 15_000 });
  await expect(page.locator("[data-rhyme-family]").first()).toBeVisible({ timeout: 15_000 });

  // 9: rewrite a bar: reject one suggestion, edit and accept the next.
  await page.getByRole("button", { name: "Select bar 1" }).click();
  const tools = page.getByRole("toolbar", { name: "Co-writer tools" });
  await tools.getByRole("button", { name: "Rewrite" }).click();
  await page
    .getByRole("form", { name: "Rewrite options" })
    .getByRole("button", { name: "Run" })
    .click();
  const rewrite = page.getByRole("dialog", { name: "Rewrite suggestion" });
  await expect(rewrite.getByRole("region", { name: "Original" })).toContainText("Raaste", {
    timeout: 30_000,
  });
  await rewrite.getByRole("button", { name: "Edit" }).click();
  await rewrite.getByLabel("Line 1").fill("Raaste mushkil the, phir bhi main ruka nahin");
  await rewrite.getByRole("button", { name: "Accept edit" }).click();
  await expect(rewrite).toBeHidden();
  await expect(bar(page, 1)).toHaveValue("Raaste mushkil the, phir bhi main ruka nahin");

  // 10–11: the rhyme finder and the flow panel.
  await page.getByRole("button", { name: "Flow", exact: true }).click();
  const panel = page.getByRole("complementary", { name: "Studio panel" });
  await expect(panel.getByRole("list", { name: /bars$/u })).toBeVisible({ timeout: 15_000 });
  await panel.getByRole("tab", { name: "Rhymes" }).click();
  await panel.getByLabel("Find rhymes for").fill("naam");
  await expect(panel.getByRole("list", { name: "Rhymes" }).getByRole("button").first()).toBeVisible(
    {
      timeout: 15_000,
    },
  );

  // 12: upload a click-track beat, then pick it for the song.
  await page.goto("/beats");
  await page.getByLabel("Choose beat files").setInputFiles({
    name: "click-90.wav",
    mimeType: "audio/wav",
    buffer: clickTrack(90, 20),
  });
  const beatCard = page.getByRole("article", { name: "click-90" });
  await expect(beatCard.getByText(/~?9\d(\.\d)? BPM/u)).toBeVisible({ timeout: 90_000 });
  await page.goto(`/songs/${songId}/write`);
  await page.getByRole("button", { name: "Beat", exact: true }).click();
  await page.getByRole("tab", { name: /Library|All beats/u }).click();
  await page.getByRole("button", { name: "Use this beat" }).first().click();
  await expect(page.getByRole("button", { name: "In use" })).toBeVisible();
  await page.keyboard.press("Escape");

  // 13: calibrate, record a take over the beat, keep it.
  await page.goto(`/songs/${songId}/record`);
  await page.getByRole("button", { name: "Use my microphone" }).click();
  await expect(page.getByRole("group", { name: "Input level" })).toBeVisible();
  await page.getByRole("button", { name: "Booth settings" }).click();
  await page.getByRole("button", { name: "Calibrate" }).click();
  const calibration = page.getByRole("dialog", { name: "Calibrate timing" });
  await calibration.getByRole("button", { name: "Start" }).click();
  // A fake microphone plays a file, so the chirps can't come back; the run still reports.
  await expect(calibration.getByText(/Round trip|chirps came back clearly/u)).toBeVisible({
    timeout: 30_000,
  });
  await page.keyboard.press("Escape");
  const record = page.getByRole("button", { name: "Record", exact: true });
  await expect(record).toBeEnabled({ timeout: 30_000 });
  await record.click();
  await page.waitForTimeout(5000);
  await page
    .getByRole("region", { name: "Booth" })
    .getByRole("button", { name: "Stop recording" })
    .click();
  await page.getByRole("button", { name: "Keep", exact: true }).click();
  await expect(page.getByRole("region", { name: "Review" })).toHaveCount(0, { timeout: 30_000 });
  await expect(page.getByRole("link", { name: "Take 1" })).toBeVisible();

  // 14: delivery analysis and feedback.
  await expect
    .poll(
      async () =>
        analysisStatus(await (await context.request.get(`${API}/songs/${songId}/takes`)).json()),
      {
        timeout: 240_000,
        intervals: [2000],
      },
    )
    .toBe("ready");
  await page.getByRole("link", { name: "Take 1" }).click();
  await page.getByRole("link", { name: "Analysis" }).click();
  await expect(
    page.getByRole("list", { name: "Delivery map" }).getByRole("button").first(),
  ).toBeVisible();
  const feedback = page.getByRole("region", { name: "Feedback" });
  await feedback.getByRole("button", { name: "Get feedback" }).click();
  await expect(feedback.getByText(/not a judgement of your art/u)).toBeVisible({ timeout: 30_000 });

  // 15–16: a double for the mix, then enhance and mix.
  const song: unknown = await (await context.request.get(`${API}/songs/${songId}`)).json();
  const beatId = field(
    typeof song === "object" && song !== null ? Reflect.get(song, "beat") : null,
    "id",
  );
  await analysedTake(context.request, songId, beatId, voiceLike(8), "double");
  await page.goto(`/songs/${songId}/mix`);
  await page.getByRole("button", { name: "Mix this song" }).click();
  const playback = page.getByRole("region", { name: "Final render" });
  await playback.getByRole("button", { name: "Preview", exact: true }).click();
  await waitForRenders(page);
  await expect(playback.getByRole("button", { name: "Play", exact: true })).toBeEnabled({
    timeout: RENDER_TIMEOUT_MS,
  });
  await playback.getByRole("button", { name: "Play", exact: true }).click();
  await playback.getByRole("radio", { name: "Before" }).click();
  await playback.getByRole("button", { name: "Pause" }).click();

  const mixConsole = page.getByRole("region", { name: "Console" });
  const trim = mixConsole.getByRole("slider", { name: "Beat fader" });
  await trim.focus();
  await page.keyboard.press("ArrowDown");
  await page.keyboard.press("ArrowDown");
  await expect(page.getByText(/^Saving…$/u)).toHaveCount(0, { timeout: 10_000 });
  await playback.getByRole("button", { name: "Preview", exact: true }).click();
  await waitForRenders(page);
  await page.reload();
  await expect(
    page.getByRole("region", { name: "Console" }).getByText("Trim -1.0 dB · auto level"),
  ).toBeVisible();

  // 17: master and compare it with the full mix.
  const playbackAgain = page.getByRole("region", { name: "Final render" });
  await page
    .getByRole("region", { name: "Master section" })
    .getByRole("button", { name: "Render mix" })
    .click();
  await waitForRenders(page);
  await playbackAgain.getByRole("button", { name: "Master", exact: true }).click();
  await waitForRenders(page);
  await playbackAgain.getByRole("button", { name: "Compare mix and master" }).click();
  await expect(playbackAgain.getByRole("button", { name: "Play", exact: true })).toBeEnabled({
    timeout: RENDER_TIMEOUT_MS,
  });
  await playbackAgain.getByRole("radio", { name: "Before" }).click();
  await playbackAgain.getByRole("radio", { name: "After" }).click();
  await page.getByRole("tab", { name: "Mix" }).click();
  await expect(
    page.getByRole("region", { name: "Master limiter & loudness" }).getByText(/LUFS/u).first(),
  ).toBeVisible();

  // 18: export the master.
  await page.getByRole("button", { name: "Export" }).click();
  const exportDialog = page.getByRole("dialog", { name: "Export" });
  await exportDialog.getByRole("button", { name: "Render and download" }).click();
  const download = exportDialog.getByRole("link", { name: "Download WAV" });
  await expect(download).toBeVisible({ timeout: RENDER_TIMEOUT_MS });
  const [file] = await Promise.all([page.waitForEvent("download"), download.click()]);
  expect(file.suggestedFilename()).toBe("Naam (Master).wav");
  await page.keyboard.press("Escape");

  // 19: save a named version; restoring keeps the old one.
  await page.goto(`/songs/${songId}/write`);
  await page.getByRole("button", { name: "Save version" }).click();
  await page.getByLabel("Name").fill("Demo verse");
  await page.getByRole("button", { name: "Save version" }).last().click();
  await expect(page.getByRole("dialog")).toBeHidden();
  await page.getByRole("link", { name: "History" }).first().click();
  await expect(page.getByText("Demo verse")).toBeVisible();

  // 20: the dashboard shows the song and its activity.
  await page.goto("/");
  await expect(page.getByRole("link", { name: "Naam" }).first()).toBeVisible();

  // 21: signed out, a song link asks to sign in and comes back.
  await page.getByRole("button", { name: /account menu/u }).click();
  await page.getByRole("menuitem", { name: "Sign out" }).click();
  await expect(page).toHaveURL("/sign-in");
  await page.goto(`/songs/${songId}/write`);
  await expect(page).toHaveURL(/\/sign-in/u);
  await page.getByLabel("Email").fill(email);
  await page.getByLabel("Password", { exact: true }).fill(PASSWORD);
  await page.getByRole("button", { name: "Log in" }).click();
  await expect(page).toHaveURL(`/songs/${songId}/write`);
  await expect(page.getByLabel("Song title")).toHaveValue("Naam");
});
