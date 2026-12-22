import { expect, test, type APIRequestContext, type Page } from "@playwright/test";
import { voiceLike } from "./support/audio-files.js";
import { openArtistSession } from "./support/session.js";
import { API } from "./support/stack.js";
import { analysedTake, field, readyBeat, songWithBeat } from "./support/takes.js";

const SAMPLE_RATE = 48_000;
const TAKE_SECONDS = 8;
const HEADER_BYTES = 44;

// The uploaded WAV as the server stored it: 16-bit from the test, 24-bit from the editor.
async function storedSamples(request: APIRequestContext, takeId: string): Promise<Float64Array> {
  const take: unknown = await (await request.get(`${API}/takes/${takeId}`)).json();
  const files: unknown =
    typeof take === "object" && take !== null ? Reflect.get(take, "files") : {};
  const wav = await (await request.get(`${API}/files/${field(files, "original_id")}`)).body();
  const bytes = wav.readUInt16LE(34) / 8;
  const full = 2 ** (bytes * 8 - 1);
  return Float64Array.from({ length: (wav.length - HEADER_BYTES) / bytes }, (_, index) => {
    return wav.readIntLE(HEADER_BYTES + index * bytes, bytes) / full;
  });
}

function loudest(samples: Float64Array, from: number, until: number): number {
  return samples
    .subarray(Math.round(from * SAMPLE_RATE), Math.round(until * SAMPLE_RATE))
    .reduce((peak, sample) => Math.max(peak, Math.abs(sample)), 0);
}

// The largest difference between a stretch of the original and the edit `shiftMs` later.
function difference(
  original: Float64Array,
  edited: Float64Array,
  from: number,
  until: number,
  shiftMs = 0,
): number {
  let worst = 0;
  const shift = Math.round((shiftMs / 1000) * SAMPLE_RATE);
  for (let at = Math.round(from * SAMPLE_RATE); at < until * SAMPLE_RATE; at += 1) {
    worst = Math.max(worst, Math.abs((original[at] ?? 0) - (edited[at + shift] ?? 0)));
  }
  return worst;
}

async function shiftOf(page: Page): Promise<number> {
  const text = await page.getByTestId("region-shift").innerText();
  return Number(/[+−](\d+) ms/u.exec(text)?.[1] ?? "0") * (text.includes("−") ? -1 : 1);
}

test("E2E-REC-09 cut, move and delete parts of a take and save it as a new one", async ({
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
  const takeId = await analysedTake(context.request, songId, beatId, voiceLike(TAKE_SECONDS));

  await page.goto(`/songs/${songId}/record`);
  await page.getByRole("button", { name: "Options for Take 1" }).click();
  await page.getByRole("menuitem", { name: "Edit" }).click();
  await expect(page.getByRole("heading", { name: "Edit Take 1" })).toBeVisible();
  const regions = page.getByRole("listbox", { name: "Vocal regions" }).getByRole("option");
  await expect(regions).toHaveCount(1, { timeout: 30_000 });
  const save = page.getByRole("button", { name: "Save as new take" });
  await expect(save).toBeDisabled();

  const box = await regions.first().boundingBox();
  if (box === null) {
    throw new Error("The take has no region on screen.");
  }
  const y = box.y + box.height / 2;
  const at = (seconds: number) => box.x + (seconds / TAKE_SECONDS) * box.width;

  // Three cuts at the playhead: the take becomes 0–2, 2–4, 4–6 and 6–8 s.
  for (const seconds of [2, 4, 6]) {
    await page.mouse.click(at(seconds), y);
    await page.keyboard.press("s");
  }
  await expect(regions).toHaveCount(4);

  // Alt drags without the grid; the arrow keys fine-tune by 10 ms.
  await page.keyboard.down("Alt");
  await page.mouse.move(at(3), y);
  await page.mouse.down();
  await page.mouse.move(at(3.2), y, { steps: 6 });
  await page.mouse.up();
  await page.keyboard.up("Alt");
  const dragged = await shiftOf(page);
  expect(dragged).toBeGreaterThan(180);
  expect(dragged).toBeLessThan(220);
  await page.keyboard.press("ArrowRight");
  const shift = await shiftOf(page);
  expect(Math.abs(shift - dragged - 10)).toBeLessThanOrEqual(1);

  await page.mouse.click(at(5), y);
  await page.keyboard.press("Delete");
  await expect(regions).toHaveCount(3);
  await page.keyboard.press("Control+z");
  await expect(regions).toHaveCount(4);
  await page.keyboard.press("Control+Shift+Z");
  await expect(regions).toHaveCount(3);

  // The edit plays at once, over the beat.
  await page.keyboard.press("Space");
  await expect(page.getByRole("button", { name: "Pause", exact: true })).toBeVisible();
  const position = page.getByTestId("editor-position");
  const before = await position.innerText();
  await expect(position).not.toHaveText(before);
  await page.keyboard.press("Space");

  await page.getByRole("link", { name: "Back to the takes" }).click();
  const leave = page.getByRole("alertdialog", { name: "Leave without saving?" });
  await leave.getByRole("button", { name: "Keep editing" }).click();
  await expect(regions).toHaveCount(3);

  await save.click();
  await expect(
    page.getByText("Saved as “Take 1 (edited)”. The original take is unchanged."),
  ).toBeVisible({
    timeout: 60_000,
  });
  await page.getByRole("button", { name: "Use this take" }).click({ timeout: 60_000 });
  await expect(page.getByText(/^“Take 1 \(edited\)” is starred/u)).toBeVisible();
  const newTakeUrl = await page.getByRole("link", { name: "Open it" }).getAttribute("href");
  await page.getByRole("link", { name: "Back to the takes" }).click();
  await expect(page.getByRole("link", { name: "Take 1 (edited)", exact: true })).toBeVisible();
  await expect(page.getByRole("button", { name: "Star Take 1 (edited)" })).toHaveAttribute(
    "aria-pressed",
    "true",
  );

  // What was saved: the ends untouched, the moved part at its new time, the deleted part silent.
  const original = await storedSamples(context.request, takeId);
  const edited = await storedSamples(context.request, newTakeUrl?.split("/").at(-1) ?? "");
  expect(edited).toHaveLength(original.length);
  expect(difference(original, edited, 0.1, 1.95)).toBeLessThan(0.001);
  expect(difference(original, edited, 6.05, 7.95)).toBeLessThan(0.001);
  expect(loudest(edited, 4.3, 5.95)).toBe(0);
  const errors = [-1, 0, 1].map((ms) => difference(original, edited, 2.05, 3.95, shift + ms));
  expect(Math.min(...errors)).toBeLessThan(0.05);
});
