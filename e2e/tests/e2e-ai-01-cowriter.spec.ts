import { expect, test, type Page } from "@playwright/test";
import { bar, signedInWithSong, waitForSaved } from "./support/songs.js";

async function writeTwoBars(page: Page) {
  await page.setViewportSize({ width: 1440, height: 900 });
  await bar(page, 1).click();
  await page.keyboard.type("Raaste mushkil the, par maine seekha street pe");
  await page.keyboard.press("Enter");
  await page.keyboard.type("Haar ke baad hi milti hai khushi jeet pe");
  await waitForSaved(page);
}

async function openCowriter(page: Page) {
  await page.getByRole("button", { name: "Co-writer", exact: true }).click();
  await expect(page.getByRole("tab", { name: "Co-writer" })).toBeVisible();
}

test("E2E-07 chat streams a reply and a proposed hook goes into the song", async ({
  page,
  context,
  request,
}) => {
  await signedInWithSong(page, context, request);
  await writeTwoBars(page);
  await openCowriter(page);
  await expect(page.getByText("of today's AI left")).toBeVisible();
  await expect(page.getByText("stub", { exact: true })).toBeVisible();

  const message = page.getByLabel("Message the co-writer");
  await message.fill("Give me hook ideas [[tool]]");
  await message.press("Enter");
  const conversation = page.getByLabel("Conversation");
  await expect(conversation.getByText("Stub co-writer reply").first()).toBeVisible({
    timeout: 15_000,
  });
  const card = conversation.getByRole("article", { name: "Hook suggestion" });
  await expect(card).toBeVisible();
  await expect(message).toHaveValue("");

  await card.getByRole("button", { name: "Compare and decide" }).click();
  const tray = page.getByRole("dialog", { name: "Hook suggestion" });
  await expect(tray.getByText("Nothing changes in your song until you accept.")).toBeVisible();
  await tray.getByRole("button", { name: "Accept", exact: true }).click();
  await expect(tray).toBeHidden();
  await expect(bar(page, 3)).toHaveValue(/Stub/u);
  await waitForSaved(page);

  await page.reload();
  await expect(bar(page, 3)).toHaveValue(/Stub/u);
  await expect(
    page.getByLabel("Conversation").getByText("Give me hook ideas [[tool]]"),
  ).toBeVisible();
  await expect(
    page.getByRole("article", { name: "Hook suggestion" }).getByText("Accepted", { exact: true }),
  ).toBeVisible();
});

test("E2E-08 a bar rewrite is compared, edited and accepted, and a reject is kept", async ({
  page,
  context,
  request,
}) => {
  await signedInWithSong(page, context, request);
  await writeTwoBars(page);
  await page.getByRole("button", { name: "Select bar 1" }).click();
  await page.getByRole("button", { name: "Select bar 2" }).click({ modifiers: ["Shift"] });
  await openCowriter(page);
  await expect(page.getByText("About B1–B2")).toBeVisible();

  await page
    .getByRole("toolbar", { name: "Co-writer tools" })
    .getByRole("button", { name: "Rewrite" })
    .click();
  await page
    .getByRole("form", { name: "Rewrite options" })
    .getByRole("button", { name: "Run" })
    .click();
  const tray = page.getByRole("dialog", { name: "Rewrite suggestion" });
  await expect(tray.getByRole("region", { name: "Original" })).toContainText("street pe", {
    timeout: 15_000,
  });
  await tray.getByRole("button", { name: "Edit" }).click();
  await tray.getByLabel("Line 1").fill("Galiyon ne sikhaya, ab main chalta beat pe");
  await tray.getByRole("button", { name: "Accept edit" }).click();
  await expect(tray).toBeHidden();
  await expect(bar(page, 1)).toHaveValue("Galiyon ne sikhaya, ab main chalta beat pe");
  await waitForSaved(page);

  await page
    .getByRole("toolbar", { name: "Co-writer tools" })
    .getByRole("button", { name: "Titles" })
    .click();
  await page
    .getByRole("form", { name: "Titles options" })
    .getByRole("button", { name: "Run" })
    .click();
  const titles = page.getByRole("dialog", { name: "Title suggestion" });
  await titles.getByRole("button", { name: "Reject" }).click({ timeout: 15_000 });
  await titles.getByRole("button", { name: "Not my style" }).click();
  await expect(titles).toBeHidden();

  await page.getByRole("tab", { name: "Suggestions" }).click();
  await expect(
    page.getByRole("article", { name: "Rewrite suggestion" }).getByText("Accepted with edits"),
  ).toBeVisible();
  await page.getByRole("button", { name: "Rejected", exact: true }).click();
  await expect(page.getByRole("article", { name: "Title suggestion" })).toBeVisible();
  await expect(page.getByRole("article", { name: "Rewrite suggestion" })).toBeHidden();
});

test("E2E-07 the flow panel hands a section to the co-writer for flow notes", async ({
  page,
  context,
  request,
}) => {
  await signedInWithSong(page, context, request);
  await writeTwoBars(page);
  await page.getByRole("button", { name: "Flow", exact: true }).click();
  await page.getByRole("button", { name: "Ask the co-writer about this flow" }).click();
  const options = page.getByRole("form", { name: "Flow notes options" });
  await expect(options).toBeVisible();
  await expect(page.getByText("About B1–B2")).toBeVisible();
  await options.getByRole("button", { name: "Run" }).click();
  const tray = page.getByRole("dialog", { name: "Flow notes suggestion" });
  await expect(tray.getByText("Notes on your bars. Nothing changes in the song.")).toBeVisible({
    timeout: 15_000,
  });
});
