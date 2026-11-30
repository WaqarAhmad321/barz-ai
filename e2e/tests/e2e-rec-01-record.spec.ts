import { expect, test, type APIRequestContext } from "@playwright/test";
import { clickTrack, fakeMicrophoneFile, voiceLike } from "./support/audio-files.js";
import { openArtistSession } from "./support/session.js";
import { API, writeHeaders } from "./support/stack.js";

test.use({
  launchOptions: {
    args: [
      "--use-fake-ui-for-media-stream",
      "--use-fake-device-for-media-stream",
      `--use-file-for-fake-audio-capture=${fakeMicrophoneFile()}`,
    ],
  },
});

function field(body: unknown, name: string): string {
  const value: unknown = typeof body === "object" && body !== null ? Reflect.get(body, name) : null;
  if (typeof value !== "string") {
    throw new Error(`The response has no ${name}.`);
  }
  return value;
}

async function readyBeat(request: APIRequestContext): Promise<string> {
  const upload = await request.post(`${API}/beats`, {
    headers: writeHeaders(),
    multipart: {
      file: { name: "rec-beat.wav", mimeType: "audio/wav", buffer: clickTrack(90, 20) },
    },
  });
  expect(upload.status()).toBe(201);
  const id = field(await upload.json(), "id");
  await expect
    .poll(
      async () => {
        return field(await (await request.get(`${API}/beats/${id}`)).json(), "analysis_status");
      },
      { timeout: 90_000, intervals: [1000] },
    )
    .toBe("ready");
  return id;
}

async function songWithBeat(request: APIRequestContext, beatId: string): Promise<string> {
  const created = await request.post(`${API}/songs`, {
    headers: writeHeaders(),
    data: { title: "Record me" },
  });
  const id = field(await created.json(), "id");
  const linked = await request.patch(`${API}/songs/${id}`, {
    headers: { ...writeHeaders(), "Content-Type": "application/merge-patch+json" },
    data: JSON.stringify({ beat_id: beatId }),
  });
  expect(linked.status()).toBe(200);
  return id;
}

test("E2E-REC-01 record a take over the beat, keep it and play it back", async ({
  page,
  context,
  request,
}) => {
  test.setTimeout(180_000);
  const session = await openArtistSession(context, request);
  await session.signIn();
  const songId = await songWithBeat(context.request, await readyBeat(context.request));

  await page.goto(`/songs/${songId}/record/new`);
  await expect(page.getByText(/Recording over “rec-beat”/u)).toBeVisible({ timeout: 30_000 });
  await page.getByRole("button", { name: "Use my microphone" }).click();
  await expect(page.getByText(/Input -?\d+ dBFS peak/u)).toBeVisible();
  await expect(page.getByText(/Estimated latency \d+ ms/u)).toBeVisible();
  const record = page.getByRole("button", { name: "Record", exact: true });
  await expect(record).toBeEnabled({ timeout: 30_000 });
  await record.click();
  await expect(page.getByRole("region", { name: "Recording" })).toBeVisible();
  await page.waitForTimeout(5000);
  await page.getByRole("button", { name: "Stop" }).click();
  await expect(page.getByText(/Recorded \d+:\d+/u)).toBeVisible();
  await page.getByRole("button", { name: "Keep", exact: true }).click();

  await expect(page).toHaveURL(new RegExp(`/songs/${songId}/record$`, "u"), { timeout: 30_000 });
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
