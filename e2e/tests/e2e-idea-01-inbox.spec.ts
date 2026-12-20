import { expect, test } from "@playwright/test";
import { openArtistSession } from "./support/session.js";

test("E2E-IDEA-01 save ideas, see them on the home card, start a song and delete another", async ({
  page,
  context,
  request,
}) => {
  const session = await openArtistSession(context, request);
  await session.signIn();

  await page.goto("/ideas");
  await expect(page.getByRole("heading", { name: "Ideas", level: 1 })).toBeVisible();
  await expect(page.getByText("No ideas yet.")).toBeVisible();

  const box = page.getByLabel("New idea");
  await box.fill("Monsoon on Tariq Road\nhook about the rain");
  await page.getByRole("button", { name: "Save idea" }).click();
  const list = page.getByRole("list", { name: "Your ideas" });
  await expect(list.getByRole("listitem").first()).toContainText("Monsoon on Tariq Road");

  await box.fill("Throwaway line");
  await box.press("Control+Enter");
  await expect(list.getByRole("listitem")).toHaveCount(2);
  await expect(list.getByRole("listitem").first()).toContainText("Throwaway line");

  await page.goto("/");
  const card = page.getByRole("region", { name: "Ideas inbox" });
  await expect(card).toContainText("Throwaway line");
  await expect(card).toContainText("Monsoon on Tariq Road");
  await card.getByRole("link", { name: "Open Ideas" }).click();
  await expect(page).toHaveURL(/\/ideas$/);

  const monsoon = list.getByRole("listitem").filter({ hasText: "Monsoon on Tariq Road" });
  await monsoon.getByRole("button", { name: "Start a song" }).click();
  await expect(page).toHaveURL(/\/songs\/[0-9a-f]{24}\/write$/);
  await expect(page.getByLabel("Song title")).toHaveValue("Monsoon on Tariq Road");

  await page.goto("/ideas");
  await expect(monsoon.getByRole("link", { name: "Open song" })).toBeVisible();
  await expect(monsoon.getByRole("button", { name: "Start a song" })).toHaveCount(0);

  const throwaway = list.getByRole("listitem").filter({ hasText: "Throwaway line" });
  await throwaway.getByRole("button", { name: "Delete" }).click();
  await page.getByRole("alertdialog").getByRole("button", { name: "Delete idea" }).click();
  await expect(throwaway).toHaveCount(0);
  await expect(list.getByRole("listitem")).toHaveCount(1);
});
