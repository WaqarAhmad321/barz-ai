import { afterAll, beforeAll, describe, expect, it, vi } from "vitest";
import {
  DRAFT_BARS_MAX,
  DRAFT_BARS_PER_SECTION_MAX,
  restoreResult,
  versionPage,
} from "@barz/shared";
import { AppError } from "../../src/core/http/errors.js";
import { songsModule, type SongsModule } from "../../src/modules/songs/index.js";
import type { AuthTestApp } from "./auth.harness.js";
import {
  buildSongsTestApp,
  createSong,
  currentDraft,
  draftOf,
  newArtist,
  saveDraft,
  type Artist,
} from "./songs.harness.js";

let ctx: AuthTestApp;
let songs: SongsModule;
let owner: Artist;
let other: Artist;

beforeAll(async () => {
  ctx = await buildSongsTestApp();
  songs = songsModule(ctx.core);
  owner = await newArtist(ctx);
  other = await newArtist(ctx);
});

afterAll(async () => {
  await ctx.close();
});

const FIVE_BARS = ["ek", "do", "teen", "chaar", "paanch"];
const IMPORT = { type: "verse", label: "WhatsApp", bars: ["naya bar", "doosra bar"] } as const;

async function codeOf(promise: Promise<unknown>): Promise<string> {
  try {
    await promise;
  } catch (error) {
    if (error instanceof AppError) return error.code;
    throw error;
  }
  throw new Error("Expected the call to fail.");
}

describe("J-SONG-18 pocket helpers: appendSection", () => {
  it("adds a section at the end after a before_import version that restores the old draft", async () => {
    const song = await createSong(owner, { title: "Pocket" });
    const old = draftOf(FIVE_BARS);
    await saveDraft(owner, song.id, 0, old);

    const appended = await songs.appendSection(owner.id, song.id, IMPORT, "whatsapp");
    expect(appended).toMatchObject({
      song_id: song.id,
      title: "Pocket",
      revision: 2,
      bar_count: 2,
    });
    const now = await currentDraft(owner, song.id);
    expect(now.revision).toBe(2);
    expect(now.draft.sections).toHaveLength(2);
    expect(now.draft.sections[0]).toEqual(old.sections[0]);
    expect(now.draft.sections[1]).toMatchObject({ type: "verse", label: "WhatsApp" });
    expect(now.draft.sections[1]?.bars.map((bar) => bar.text)).toEqual(IMPORT.bars);

    const versions = versionPage.parse(
      (await owner.browser.get(`/songs/${song.id}/versions`)).body,
    );
    expect(versions.items[0]).toMatchObject({ id: appended.version_id, reason: "before_import" });
    const restored = restoreResult.parse(
      (
        await owner.browser.post(`/songs/${song.id}/versions/${appended.version_id}/restore`, {
          base_revision: 2,
        })
      ).body,
    );
    expect(restored.draft).toEqual(old);
    expect((await currentDraft(owner, song.id)).draft).toEqual(old);
  });

  it("retries once on a revision conflict, then gives up with revision_conflict", async () => {
    const song = await createSong(owner, { title: "Busy" });
    await saveDraft(owner, song.id, 0, draftOf(FIVE_BARS));
    const save = vi.spyOn(songs.ctx.songs, "saveDraft");
    try {
      save.mockResolvedValueOnce(null);
      await songs.appendSection(owner.id, song.id, IMPORT, "whatsapp");
      expect(save).toHaveBeenCalledTimes(2);
      expect((await currentDraft(owner, song.id)).draft.sections).toHaveLength(2);

      save.mockClear();
      save.mockResolvedValueOnce(null).mockResolvedValueOnce(null);
      expect(await codeOf(songs.appendSection(owner.id, song.id, IMPORT, "whatsapp"))).toBe(
        "revision_conflict",
      );
      expect(save).toHaveBeenCalledTimes(2);
    } finally {
      save.mockRestore();
    }
    const after = await currentDraft(owner, song.id);
    expect(after).toMatchObject({ revision: 2 });
    expect(after.draft.sections).toHaveLength(2);
  });

  it("refuses a full draft, an archived song and another artist's song, changing nothing", async () => {
    const full = await createSong(owner, { title: "Full" });
    const sectionSizes = [...Array<number>(6).fill(DRAFT_BARS_PER_SECTION_MAX), 16];
    expect(sectionSizes.reduce((sum, size) => sum + size, 0)).toBe(DRAFT_BARS_MAX);
    const sections = sectionSizes.map((size, s) =>
      Array.from({ length: size }, (_, b) => `${String(s)} bar ${String(b)}`),
    );
    await saveDraft(owner, full.id, 0, draftOf(...sections));
    expect(await codeOf(songs.appendSection(owner.id, full.id, IMPORT, "whatsapp"))).toBe(
      "draft_limit_reached",
    );
    expect((await currentDraft(owner, full.id)).revision).toBe(1);

    const filed = await createSong(owner, { title: "Filed" });
    await owner.browser.patch(`/songs/${filed.id}`, { archived: true });
    expect(await codeOf(songs.appendSection(owner.id, filed.id, IMPORT, "whatsapp"))).toBe(
      "song_archived",
    );

    const theirs = await createSong(other, { title: "Theirs" });
    expect(await codeOf(songs.appendSection(owner.id, theirs.id, IMPORT, "whatsapp"))).toBe(
      "not_found",
    );
    expect((await currentDraft(other, theirs.id)).revision).toBe(0);
  });
});

describe("J-SONG-18 pocket helpers: findSongsByTitle", () => {
  it("ranks exact over partial, ignores case, accents and token order, and stops at 5", async () => {
    const artist = await newArtist(ctx);
    const stranger = await newArtist(ctx);
    await createSong(artist, { title: "Raat" });
    for (const title of ["Raat ki Baat", "Lambi Raat", "Raat Café", "RAAT 4", "Raat 5"]) {
      await createSong(artist, { title });
    }
    await createSong(artist, { title: "Din" });
    await createSong(stranger, { title: "Raat" });

    const found = await songs.findSongsByTitle(artist.id, "raat");
    expect(found).toHaveLength(5);
    expect(found[0]).toMatchObject({ title: "Raat", exact: true });
    expect(found.slice(1).every((song) => !song.exact)).toBe(true);
    expect(found[1]?.title).toBe("Raat 5");

    expect((await songs.findSongsByTitle(artist.id, "baat KI raat")).map((s) => s.title)).toEqual([
      "Raat ki Baat",
    ]);
    expect((await songs.findSongsByTitle(artist.id, "cafe")).map((s) => s.title)).toEqual([
      "Raat Café",
    ]);
    expect(await songs.findSongsByTitle(artist.id, ".*")).toEqual([]);
    expect(await songs.findSongsByTitle(artist.id, "   ")).toEqual([]);
    const strangers = await songs.findSongsByTitle(stranger.id, "raat");
    expect(strangers.map((song) => song.title)).toEqual(["Raat"]);
  });
});
