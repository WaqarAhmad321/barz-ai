import { randomUUID } from "node:crypto";
import { expect } from "vitest";
import { draftState, songDetail, type Draft, type SongDetail } from "@barz/shared";
import {
  accountOf,
  buildAuthTestApp,
  verifiedArtist,
  type ApiResponse,
  type AuthTestApp,
  type Browser,
} from "./auth.harness.js";

export interface Artist {
  browser: Browser;
  id: string;
}

export async function buildSongsTestApp(): Promise<AuthTestApp> {
  return buildAuthTestApp();
}

export async function newArtist(ctx: AuthTestApp): Promise<Artist> {
  const browser = await verifiedArtist(ctx, `artist-${randomUUID()}@example.com`);
  return { browser, id: accountOf(await browser.get("/me")).id };
}

export function barId(section: number, bar: number): string {
  return `bar-${String(section).padStart(2, "0")}-${String(bar).padStart(3, "0")}`;
}

export function sectionId(section: number): string {
  return `section-${String(section).padStart(2, "0")}`;
}

// One verse per list of bar texts, with stable ids derived from their positions.
export function draftOf(...sections: string[][]): Draft {
  return {
    sections: sections.map((bars, s) => ({
      id: sectionId(s),
      type: "verse",
      label: "",
      bars: bars.map((text, b) => ({ id: barId(s, b), text })),
    })),
  };
}

export const songOf = (response: ApiResponse): SongDetail => songDetail.parse(response.body);

export async function createSong(artist: Artist, body: object = {}): Promise<SongDetail> {
  const response = await artist.browser.post("/songs", body);
  expect(response.status).toBe(201);
  return songOf(response);
}

export async function saveDraft(
  artist: Artist,
  songId: string,
  baseRevision: number,
  draft: Draft,
): Promise<ApiResponse> {
  return artist.browser.put(`/songs/${songId}/draft`, { base_revision: baseRevision, draft });
}

export async function currentDraft(artist: Artist, songId: string) {
  const response = await artist.browser.get(`/songs/${songId}/draft`);
  expect(response.status).toBe(200);
  return draftState.parse(response.body);
}
