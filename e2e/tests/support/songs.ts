import { expect, type APIRequestContext, type BrowserContext, type Page } from "@playwright/test";
import { SETUP_API, writeHeaders } from "./stack.js";
import { openArtistSession } from "./session.js";

export interface CreatedSong {
  readonly id: string;
}

export async function signedInWithSong(
  page: Page,
  context: BrowserContext,
  request: APIRequestContext,
  title = "Journey song",
): Promise<CreatedSong> {
  const session = await openArtistSession(context, request);
  await session.signIn();
  const response = await context.request.post(`${SETUP_API}/songs`, {
    data: { title, brief: { theme: "A journey test" } },
    headers: writeHeaders(),
  });
  expect(response.status()).toBe(201);
  const body: unknown = await response.json();
  const id = typeof body === "object" && body !== null && "id" in body ? body.id : null;
  if (typeof id !== "string") {
    throw new Error("Creating a song returned no id.");
  }
  await page.goto(`/songs/${id}/write`);
  await expect(page.getByLabel("Song title")).toHaveValue(title);
  return { id };
}

export function bar(page: Page, number: number) {
  return page.getByRole("textbox", { name: `Bar ${String(number)}`, exact: true });
}

// Waits until every edit in the editor is confirmed by the server, not just for the word "Saved",
// which a song shows before its first edit.
export async function waitForSaved(page: Page): Promise<void> {
  const indicator = page.getByTestId("save-indicator");
  await expect(indicator).toHaveAttribute("data-pending", "false", { timeout: 10_000 });
  await expect(indicator).toHaveAttribute("data-state", "saved");
}
