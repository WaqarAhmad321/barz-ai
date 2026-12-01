import { expect, test } from "@playwright/test";
import { bar, signedInWithSong, waitForSaved } from "./support/songs.js";

test("E2E-SONG-01 write bars, wait for Saved, reload, and the text is intact", async ({
  page,
  context,
  request,
}) => {
  await signedInWithSong(page, context, request);
  await bar(page, 1).click();
  await page.keyboard.type("Raat ki sarak pe chalta");
  await page.keyboard.press("Enter");
  await page.keyboard.type("Dil mein hai toofan");
  await expect(bar(page, 2)).toHaveValue("Dil mein hai toofan");
  await waitForSaved(page);

  await page.reload();
  await expect(bar(page, 1)).toHaveValue("Raat ki sarak pe chalta");
  await expect(bar(page, 2)).toHaveValue("Dil mein hai toofan");
  await expect(page.getByRole("button", { name: /Status: Writing/ })).toBeVisible();

  await bar(page, 2).click();
  await page.keyboard.press("Home");
  await page.keyboard.press("Backspace");
  await expect(bar(page, 1)).toHaveValue("Raat ki sarak pe chaltaDil mein hai toofan");
  await page.keyboard.press("ControlOrMeta+z");
  await expect(bar(page, 2)).toHaveValue("Dil mein hai toofan");
});

test("E2E-SONG-05 an Urdu-script bar renders right to left beside a Roman Urdu bar", async ({
  page,
  context,
  request,
}) => {
  await signedInWithSong(page, context, request);
  await bar(page, 1).click();
  await page.keyboard.type("Dil ki baat");
  await page.keyboard.press("Enter");
  await page.keyboard.insertText("دل کی بات");
  await expect(bar(page, 1)).toHaveAttribute("dir", "ltr");
  await expect(bar(page, 2)).toHaveAttribute("dir", "rtl");
  await expect(bar(page, 2)).toHaveAttribute("lang", "ur");
  await waitForSaved(page);
});
