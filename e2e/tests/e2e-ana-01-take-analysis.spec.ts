import { expect, test } from "@playwright/test";
import { voiceLike } from "./support/audio-files.js";
import { openArtistSession } from "./support/session.js";
import { API, writeHeaders } from "./support/stack.js";
import { field, readyBeat, songWithBeat } from "./support/takes.js";

const LYRICS = ["Raaste mushkil the par main ruka nahin", "Haar ke baad hi jeet ka maza hai"];

test("E2E-ANA-01 a take's delivery map, bar drawer, list view and metric cards", async ({
  page,
  context,
  request,
}) => {
  test.setTimeout(300_000);
  const session = await openArtistSession(context, request);
  await session.signIn();
  const beatId = await readyBeat(context.request);
  const songId = await songWithBeat(context.request, beatId);
  const song: unknown = await (await context.request.get(`${API}/songs/${songId}`)).json();
  const revision: unknown =
    typeof song === "object" && song !== null ? Reflect.get(song, "revision") : null;
  expect(typeof revision).toBe("number");
  const saved = await context.request.put(`${API}/songs/${songId}/draft`, {
    headers: writeHeaders(),
    data: {
      base_revision: revision,
      draft: {
        sections: [
          {
            id: "verse-e2e-01",
            type: "verse",
            label: "",
            bars: LYRICS.map((text, index) => ({ id: `verse-bar-e2e-${String(index)}`, text })),
          },
        ],
      },
    },
  });
  expect(saved.status()).toBe(200);
  const upload = await context.request.post(`${API}/songs/${songId}/takes`, {
    headers: writeHeaders(),
    multipart: {
      file: { name: "verse.wav", mimeType: "audio/wav", buffer: voiceLike(8) },
      metadata: JSON.stringify({
        source: "uploaded",
        beat_id: beatId,
        role: "main",
        timing_hint: "starts_with_beat",
      }),
    },
  });
  expect(upload.status()).toBe(201);
  const takeId = field(await upload.json(), "id");
  await expect
    .poll(
      async () =>
        field(
          await (await context.request.get(`${API}/takes/${takeId}`)).json(),
          "analysis_status",
        ),
      { timeout: 240_000, intervals: [2000] },
    )
    .toBe("ready");

  await page.goto(`/songs/${songId}/record/takes/${takeId}`);
  await page.getByRole("link", { name: "Analysis" }).click();
  await expect(page.getByRole("heading", { name: "Delivery" })).toBeVisible();
  const map = page.getByRole("list", { name: "Delivery map" });
  const rows = map.getByRole("button");
  await expect(rows.first()).toBeVisible();
  await expect(rows.first()).toHaveAccessibleName(/^Bar \d+: /u);

  await rows.first().focus();
  if ((await rows.count()) > 1) {
    await page.keyboard.press("ArrowDown");
    await expect(rows.nth(1)).toBeFocused();
  }
  await page.keyboard.press("Enter");
  const drawer = page.getByRole("dialog");
  await expect(drawer.getByRole("heading", { name: /^Bar \d+/u })).toBeVisible();
  await expect(drawer.getByText("Syllables written / delivered")).toBeVisible();
  await expect(drawer.getByRole("button", { name: "Play bar" })).toBeVisible();
  await page.keyboard.press("Escape");
  await expect(drawer).toBeHidden();

  await page.getByRole("radio", { name: "List" }).click();
  await expect(page.getByRole("table", { name: "Delivery by bar" })).toBeVisible();

  const timing = page.getByRole("region", { name: "Metrics" });
  await expect(timing.getByText("Recording quality")).toBeVisible();
  await timing.getByText("Limits").first().click();
  await expect(timing.getByText(/uncalibrated latency shifts it/u)).toBeVisible();
});
