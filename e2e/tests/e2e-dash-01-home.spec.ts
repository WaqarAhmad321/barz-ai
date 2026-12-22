import { AxeBuilder } from "@axe-core/playwright";
import { expect, test, type APIRequestContext, type BrowserContext } from "@playwright/test";
import { API, hasNoHorizontalScroll, writeHeaders } from "./support/stack.js";
import { openArtistSession } from "./support/session.js";

async function seedSongs(context: BrowserContext, songs: { title: string; theme: string }[]) {
  for (const song of songs) {
    const response = await context.request.post(`${API}/songs`, {
      data: { title: song.title, brief: { theme: song.theme } },
      headers: writeHeaders(),
    });
    expect(response.status()).toBe(201);
  }
}

async function signIn(context: BrowserContext, request: APIRequestContext) {
  const session = await openArtistSession(context, request);
  await session.signIn();
}

test("E2E-DASH-01 a new artist starts a song from the empty studio and finds it on return", async ({
  page,
  context,
  request,
}) => {
  await signIn(context, request);
  await page.goto("/");
  await expect(page.getByRole("heading", { name: "Your studio is ready." })).toBeVisible();
  await page.getByLabel("What's on your mind?").fill("Coming up from nothing");
  await page.getByRole("button", { name: "Start writing" }).click();
  await expect(page).toHaveURL(/\/songs\/[0-9a-f]{24}\/write$/);
  await expect(page.getByLabel("What's this song about?")).toHaveValue("Coming up from nothing");
  await page.keyboard.press("Escape");

  await page.getByRole("link", { name: "Songs" }).first().click();
  await expect(page).toHaveURL("/");
  await expect(page.getByRole("heading", { name: "Pick up where you left off" })).toBeVisible();
  await expect(page.getByRole("link", { name: "Untitled song" }).first()).toBeVisible();
});

test("E2E-DASH-02 search, status chips, sort and archived live in the URL", async ({
  page,
  context,
  request,
}) => {
  await signIn(context, request);
  await seedSongs(context, [
    { title: "Barish", theme: "Monsoon nights" },
    { title: "Chand", theme: "Moonlight" },
    { title: "Aasman", theme: "Sky high" },
  ]);
  await page.goto("/");
  const library = page.getByRole("region", { name: "Songs" });
  await expect(library.getByRole("article")).toHaveCount(3);

  await page.keyboard.press("/");
  await expect(page.getByLabel("Search songs")).toBeFocused();
  await page.keyboard.type("monsoon");
  await expect(page.getByLabel("Search songs")).toHaveValue("monsoon");
  await expect(page).toHaveURL(/q=monsoon/);
  await expect(library.getByRole("article")).toHaveCount(1);
  await expect(library.getByRole("link", { name: "Barish" })).toBeVisible();
  await page.reload();
  await expect(page.getByLabel("Search songs")).toHaveValue("monsoon");
  await expect(library.getByRole("article")).toHaveCount(1);
  await page.getByLabel("Search songs").press("Escape");
  await expect(library.getByRole("article")).toHaveCount(3);

  await page.getByLabel("Sort").selectOption("title");
  await expect(page).toHaveURL(/sort=title/);
  await expect(library.getByRole("heading", { level: 3 }).first()).toHaveText("Aasman");

  await page.getByRole("button", { name: /^Writing/ }).click();
  await expect(page).toHaveURL(/status=writing/);
  await expect(page.getByText("No songs in Writing yet.")).toBeVisible();
  await page.getByRole("button", { name: /^Writing/ }).click();

  await page.goto("/?status=nonsense&sort=random");
  await expect(page).toHaveURL("/");
});

test("E2E-DASH-03 card actions change status, archive, duplicate and delete", async ({
  page,
  context,
  request,
}) => {
  await signIn(context, request);
  await seedSongs(context, [{ title: "Dhoop", theme: "Summer heat" }]);
  await page.goto("/");
  const library = page.getByRole("region", { name: "Songs" });

  await library.getByRole("button", { name: "Menu for Dhoop" }).click();
  await page.getByRole("menuitem", { name: "Status" }).click();
  await page.getByRole("menuitem", { name: "Mixing" }).click();
  await expect(library.getByText("Mixing", { exact: true })).toBeVisible();
  await expect(page.getByRole("button", { name: /^Mixing 1/ })).toBeVisible();

  await library.getByRole("button", { name: "Menu for Dhoop" }).click();
  await page.getByRole("menuitem", { name: "Duplicate" }).click();
  await expect(page).toHaveURL(/\/songs\/[0-9a-f]{24}\/write$/);
  await expect(page.getByLabel("Song title")).toHaveValue("Dhoop (copy)");
  await page.goto("/");

  await library.getByRole("button", { name: "Menu for Dhoop (copy)" }).click();
  await page.getByRole("menuitem", { name: "Archive" }).click();
  await expect(library.getByRole("link", { name: "Dhoop (copy)" })).toBeHidden();
  await page.getByRole("button", { name: /^Archived/ }).click();
  await expect(library.getByRole("link", { name: "Dhoop (copy)" })).toBeVisible();
  await page.getByRole("button", { name: /^Archived/ }).click();

  await library.getByRole("button", { name: "Menu for Dhoop" }).click();
  await page.getByRole("menuitem", { name: "Delete" }).click();
  await page.getByRole("button", { name: "Delete song" }).click();
  await expect(library.getByRole("link", { name: "Dhoop", exact: true })).toBeHidden();
});

test("E2E-DASH-04 the studio home fits a phone and passes axe", async ({
  page,
  context,
  request,
}) => {
  await signIn(context, request);
  await seedSongs(context, [
    {
      title: "Raat",
      theme: "Late nights in Lahore, chai going cold and nobody left on the road to talk to",
    },
  ]);
  await page.setViewportSize({ width: 375, height: 812 });
  await page.goto("/");
  await expect(page.getByRole("link", { name: "Raat" }).first()).toBeVisible();
  expect(await hasNoHorizontalScroll(page)).toBe(true);
  const { violations } = await new AxeBuilder({ page }).analyze();
  expect(violations.filter((v) => ["serious", "critical"].includes(v.impact ?? ""))).toEqual([]);
});
