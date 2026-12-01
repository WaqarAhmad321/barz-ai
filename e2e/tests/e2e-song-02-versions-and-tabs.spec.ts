import { expect, test } from "@playwright/test";
import { bar, signedInWithSong, waitForSaved } from "./support/songs.js";

test("E2E-SONG-04 save a version, edit, compare word changes, restore", async ({
  page,
  context,
  request,
}) => {
  const song = await signedInWithSong(page, context, request);
  await bar(page, 1).click();
  await page.keyboard.type("dil ki baat hai");
  await waitForSaved(page);

  await page.getByRole("button", { name: "Save version" }).click();
  await page.getByLabel("Name").fill("First take");
  await page.getByRole("button", { name: "Save version" }).last().click();
  await expect(page.getByRole("dialog")).toBeHidden();

  await bar(page, 1).fill("dil ki raat hai");
  await waitForSaved(page);

  await page.getByRole("link", { name: "History" }).first().click();
  await expect(page).toHaveURL(`/songs/${song.id}/history`);
  // The history entry, not the "Saved version" toast that can still be on screen.
  await expect(page.getByText(/v1 First take/u)).toBeVisible();
  await page.getByRole("link", { name: "Compare with current" }).first().click();
  await expect(page.getByRole("status").filter({ hasText: "1 changed" })).toBeVisible();
  await expect(page.locator(".line-through", { hasText: "baat" })).toBeVisible();
  await expect(page.locator(".underline", { hasText: "raat" })).toBeVisible();

  await page.getByRole("button", { name: "Restore v1" }).click();
  await page.getByRole("button", { name: "Restore", exact: true }).click();
  await expect(page.getByText(/Restored v1/)).toBeVisible();

  await page.getByRole("link", { name: "Write" }).first().click();
  await expect(bar(page, 1)).toHaveValue("dil ki baat hai");
  await page.reload();
  await expect(bar(page, 1)).toHaveValue("dil ki baat hai");
  await page.goto(`/songs/${song.id}/history`);
  await expect(page.getByText("Before a restore")).toBeVisible();
});

test("E2E-SONG-02 two devices edit the same bar and both texts survive", async ({
  page,
  context,
  request,
  browser,
}) => {
  const song = await signedInWithSong(page, context, request);
  await bar(page, 1).click();
  await page.keyboard.type("shared line");
  await waitForSaved(page);

  const otherDevice = await browser.newContext({ storageState: await context.storageState() });
  const second = await otherDevice.newPage();
  await second.goto(`/songs/${song.id}/write`);
  await expect(bar(second, 1)).toHaveValue("shared line");

  await bar(second, 1).fill("second device wrote this");
  await waitForSaved(second);
  await bar(page, 1).fill("first device wrote this");
  await expect(page.getByText(/Merged changes from another tab/)).toBeVisible({ timeout: 10_000 });
  await expect(bar(page, 1)).toHaveValue("second device wrote this");
  await expect(bar(page, 2)).toHaveValue("first device wrote this");
  await expect(page.getByText(/Two versions/)).toBeVisible();
  await waitForSaved(page);

  await second.reload();
  await expect(bar(second, 1)).toHaveValue("second device wrote this");
  await expect(bar(second, 2)).toHaveValue("first device wrote this");
  await otherDevice.close();
});

test("E2E-SONG-03 lyrics typed offline are kept on the device and recovered on reopen", async ({
  page,
  context,
  request,
  browser,
}) => {
  const song = await signedInWithSong(page, context, request);
  await bar(page, 1).click();
  await page.keyboard.type("online line");
  await waitForSaved(page);

  await context.setOffline(true);
  await bar(page, 1).fill("written while offline");
  await expect(page.getByTestId("save-indicator")).toContainText("Offline", { timeout: 10_000 });
  await expect
    .poll(() =>
      page.evaluate(() => {
        for (let index = 0; index < localStorage.length; index += 1) {
          const key = localStorage.key(index) ?? "";
          if (
            key.startsWith("barz:draft:") &&
            (localStorage.getItem(key) ?? "").includes("written while offline")
          ) {
            return true;
          }
        }
        return false;
      }),
    )
    .toBe(true);

  // The same device reopening the app: its storage, with the offline tab still open and silent,
  // so no late save can reach the server first.
  const reopenedDevice = await browser.newContext({ storageState: await context.storageState() });
  const reopened = await reopenedDevice.newPage();
  await reopened.goto(`/songs/${song.id}/write`);
  await expect(bar(reopened, 1)).toHaveValue("written while offline");
  await expect(reopened.getByText(/Recovered unsaved lyrics/)).toBeVisible();
  await waitForSaved(reopened);

  const fresh = await reopenedDevice.newPage();
  await fresh.goto(`/songs/${song.id}/write`);
  await expect(bar(fresh, 1)).toHaveValue("written while offline");
  await reopenedDevice.close();
});
