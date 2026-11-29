import { Types } from "mongoose";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import {
  historyPage,
  songPage,
  versionDetail,
  versionPage,
  versionSummary,
  type HistoryEvent,
  type SongBeat,
} from "@barz/shared";
import { AppError } from "../../src/core/http/errors.js";
import {
  registerBeatLibrary,
  registerHistorySource,
  registerSongDataDeleter,
  songsModule,
  type BeatLookup,
} from "../../src/modules/songs/index.js";
import { expectProblem, type AuthTestApp } from "./auth.harness.js";
import {
  barId,
  buildSongsTestApp,
  createSong,
  currentDraft,
  draftOf,
  newArtist,
  saveDraft,
  sectionId,
  songOf,
  type Artist,
} from "./songs.harness.js";

let ctx: AuthTestApp;
let owner: Artist;
let other: Artist;
const beats = new Map<string, { owner: string; lookup: BeatLookup; summary: SongBeat }>();
const purged: string[] = [];
const takeEvents = new Map<string, HistoryEvent[]>();

function fakeBeat(ownerId: string, status: BeatLookup["status"]): string {
  const id = new Types.ObjectId().toHexString();
  beats.set(id, {
    owner: ownerId,
    lookup: { status },
    summary: { id, title: `Beat ${id.slice(-4)}`, bpm: 92, key: null, archived_at: null },
  });
  return id;
}

beforeAll(async () => {
  ctx = await buildSongsTestApp();
  owner = await newArtist(ctx);
  other = await newArtist(ctx);
  registerBeatLibrary(ctx.core, {
    findBeat: (userId, beatId) => {
      const beat = beats.get(beatId);
      return Promise.resolve(beat?.owner === userId ? beat.lookup : null);
    },
    getBeatSummaries: (userId, beatIds) =>
      Promise.resolve(
        new Map(
          beatIds.flatMap((beatId) => {
            const beat = beats.get(beatId);
            return beat?.owner === userId ? [[beatId, beat.summary] as const] : [];
          }),
        ),
      ),
    markBeatUsed: () => Promise.resolve(),
  });
  registerSongDataDeleter(ctx.core, "recordings", (_userId, songId) => {
    purged.push(songId);
    return Promise.resolve();
  });
  registerHistorySource(ctx.core, "take", (_userId, songId, { before, limit }) =>
    Promise.resolve(
      (takeEvents.get(songId) ?? [])
        .filter(
          (event) =>
            before === null ||
            new Date(event.at) < before.at ||
            (new Date(event.at).getTime() === before.at.getTime() && event.id < before.id),
        )
        .slice(0, limit),
    ),
  );
});

afterAll(async () => {
  await ctx.close();
});

describe("J-SONG-11 duplicate", () => {
  it("copies brief, draft and beat but no versions", async () => {
    const beatId = fakeBeat(owner.id, "ready");
    const song = await createSong(owner, { title: "Original", brief: { theme: "Roots" } });
    await saveDraft(owner, song.id, 0, draftOf(["copy me"]));
    await owner.browser.patch(`/songs/${song.id}`, { beat_id: beatId });
    await owner.browser.post(`/songs/${song.id}/versions`, { name: "Keep", base_revision: 1 });

    const response = await owner.browser.post(`/songs/${song.id}/copies`);
    expect(response.status).toBe(201);
    const copy = songOf(response);
    expect(copy).toMatchObject({
      title: "Original (copy)",
      status: "writing",
      revision: 0,
      brief: { theme: "Roots" },
      beat: { id: beatId, bpm: 92 },
    });
    expect((await currentDraft(owner, copy.id)).draft).toEqual(draftOf(["copy me"]));
    const versions = versionPage.parse(
      (await owner.browser.get(`/songs/${copy.id}/versions`)).body,
    );
    expect(versions.items).toEqual([]);
    expectProblem(await other.browser.post(`/songs/${song.id}/copies`), 404, "not_found");
  });
});

describe("J-SONG-12 archive", () => {
  it("hides archived songs from the default list and keeps them editable", async () => {
    const artist = await newArtist(ctx);
    const song = await createSong(artist, { title: "Filed away" });
    await artist.browser.patch(`/songs/${song.id}`, { archived: true });
    const live = songPage.parse((await artist.browser.get("/songs")).body);
    expect(live.items.map((item) => item.id)).not.toContain(song.id);
    const archived = songPage.parse((await artist.browser.get("/songs?archived=true")).body);
    expect(archived.items.map((item) => item.id)).toEqual([song.id]);
    expect((await saveDraft(artist, song.id, 0, draftOf(["still writing"]))).status).toBe(200);
  });
});

describe("J-SONG-13 delete", () => {
  it("hides the song at once, purges by job, and answers a repeat delete with 204", async () => {
    const song = await createSong(owner);
    await saveDraft(owner, song.id, 0, draftOf(["gone soon"]));
    await owner.browser.post(`/songs/${song.id}/versions`, { name: "Last", base_revision: 1 });
    expectProblem(await other.browser.delete(`/songs/${song.id}`), 404, "not_found");

    expect((await owner.browser.delete(`/songs/${song.id}`)).status).toBe(204);
    for (const path of ["", "/draft", "/versions", "/history"]) {
      expectProblem(await owner.browser.get(`/songs/${song.id}${path}`), 404, "not_found");
    }
    await expect(songsModule(ctx.core).getSongForOwner(owner.id, song.id)).rejects.toThrow(
      AppError,
    );

    await ctx.core.jobs.runUntilIdle();
    expect(purged).toContain(song.id);
    expect(
      await ctx.db
        .collection("song_versions")
        .countDocuments({ song_id: new Types.ObjectId(song.id) }),
    ).toBe(0);
    const tombstone = await ctx.db
      .collection("songs")
      .findOne({ _id: new Types.ObjectId(song.id) });
    expect(Object.keys(tombstone ?? {}).sort()).toEqual([
      "_id",
      "deleted_at",
      "expire_at",
      "owner_id",
    ]);
    expect((await owner.browser.delete(`/songs/${song.id}`)).status).toBe(204);
    expectProblem(await other.browser.delete(`/songs/${song.id}`), 404, "not_found");
  });
});

describe("J-SONG-15 list", () => {
  it("searches literally, filters by status and pages every sort without duplicates", async () => {
    const artist = await newArtist(ctx);
    const titles = ["Barish", "aasman", "Chand", "Dhoop", "Ek Pal"];
    const created = [];
    for (const title of titles) {
      created.push(await createSong(artist, { title }));
    }
    const [first, second] = created;
    if (first === undefined || second === undefined) {
      throw new Error("Songs were not created.");
    }
    await saveDraft(artist, first.id, 0, draftOf(["dil ki baat", "دل کی بات"]));
    await artist.browser.patch(`/songs/${second.id}`, { brief: { theme: 'Monsoon {"$ne":1}' } });

    const search = async (q: string) =>
      songPage.parse((await artist.browser.get(`/songs?q=${encodeURIComponent(q)}`)).body).items;
    expect((await search("KI BAAT")).map((s) => s.id)).toEqual([first.id]);
    expect((await search("دل کی")).map((s) => s.id)).toEqual([first.id]);
    expect((await search("monsoon")).map((s) => s.id)).toEqual([second.id]);
    expect(await search(".*")).toEqual([]);
    expect((await search('{"$ne":1}')).map((s) => s.id)).toEqual([second.id]);

    const writing = songPage.parse((await artist.browser.get("/songs?status=writing")).body);
    expect(writing.items.map((s) => s.id)).toEqual([first.id]);

    for (const sort of ["recent", "created", "title", "progress"]) {
      const seen: string[] = [];
      let cursor: string | null = null;
      do {
        const query: string = cursor === null ? "" : `&cursor=${encodeURIComponent(cursor)}`;
        const page = songPage.parse(
          (await artist.browser.get(`/songs?sort=${sort}&limit=2${query}`)).body,
        );
        seen.push(...page.items.map((s) => s.id));
        cursor = page.next_cursor;
      } while (cursor !== null);
      expect(new Set(seen).size).toBe(titles.length);
      expect(seen).toHaveLength(titles.length);
    }
    const byTitle = songPage.parse((await artist.browser.get("/songs?sort=title")).body);
    expect(byTitle.items.map((s) => s.title)).toEqual([
      "aasman",
      "Barish",
      "Chand",
      "Dhoop",
      "Ek Pal",
    ]);

    for (const bad of ["cursor=nope", "sort=random", "limit=101", "q=a", "status=done"]) {
      expectProblem(await artist.browser.get(`/songs?${bad}`), 400, "validation_failed");
    }
  });
});

describe("J-SONG-07 apply_suggestion", () => {
  it("applies changes in a transaction, snapshots first and refuses stale targets", async () => {
    const song = await createSong(owner);
    await saveDraft(owner, song.id, 0, draftOf(["old line one", "old line two"]));
    const songs = songsModule(ctx.core);

    const applied = await ctx.core.withTransaction((session) =>
      songs.applySuggestion(
        owner.id,
        song.id,
        {
          kind: "replace_bars",
          section_id: sectionId(0),
          bar_ids: [barId(0, 1)],
          original_texts: ["old line two"],
          new_bars: [{ text: "new line two" }, { text: "new line three" }],
        },
        1,
        session,
        { suggestion_id: new Types.ObjectId().toHexString(), suggestion_kind: "rewrite" },
      ),
    );
    expect(applied.revision).toBe(2);
    expect(applied.applied_bar_ids).toHaveLength(2);
    expect(applied.draft.sections[0]?.bars.map((bar) => bar.text)).toEqual([
      "old line one",
      "new line two",
      "new line three",
    ]);
    const snapshot = versionDetail.parse(
      (await owner.browser.get(`/songs/${song.id}/versions/${applied.version_id}`)).body,
    );
    expect(snapshot).toMatchObject({
      reason: "ai_accept",
      draft: draftOf(["old line one", "old line two"]),
    });

    const sections = await ctx.core.withTransaction((session) =>
      songs.applySuggestion(
        owner.id,
        song.id,
        {
          kind: "insert_sections",
          after_section_id: null,
          sections: [{ type: "hook", label: "", bars: [] }],
        },
        2,
        session,
      ),
    );
    expect(sections.draft.sections.map((s) => s.type)).toEqual(["verse", "hook"]);

    await ctx.core.withTransaction((session) =>
      songs.applySuggestion(
        owner.id,
        song.id,
        { kind: "update_brief", theme: "City lights", story: "A story", notes_append: "More" },
        3,
        session,
      ),
    );
    const detail = songOf(await owner.browser.get(`/songs/${song.id}`));
    expect(detail).toMatchObject({ revision: 3, brief: { theme: "City lights", notes: "More" } });

    const attempt = (change: Parameters<typeof songs.applySuggestion>[2], revision: number) =>
      ctx.core.withTransaction((session) =>
        songs.applySuggestion(owner.id, song.id, change, revision, session),
      );
    await expect(attempt({ kind: "set_title", title: "Late" }, 1)).rejects.toMatchObject({
      code: "revision_conflict",
    });
    await expect(
      attempt(
        {
          kind: "replace_bars",
          section_id: sectionId(0),
          bar_ids: [barId(0, 0)],
          original_texts: ["not what it says"],
          new_bars: [{ text: "x" }],
        },
        3,
      ),
    ).rejects.toMatchObject({ code: "draft_target_changed" });
    await expect(
      attempt(
        {
          kind: "insert_bars",
          section_id: sectionId(0),
          after_bar_id: null,
          new_bars: Array.from({ length: 70 }, () => ({ text: "too many" })),
        },
        3,
      ),
    ).rejects.toMatchObject({ code: "draft_limit_reached" });

    const versionsBefore = versionPage.parse(
      (await owner.browser.get(`/songs/${song.id}/versions`)).body,
    );
    await expect(
      ctx.core.withTransaction(async (session) => {
        await songs.applySuggestion(
          owner.id,
          song.id,
          { kind: "set_title", title: "Rolled back" },
          3,
          session,
        );
        throw new Error("caller aborts");
      }),
    ).rejects.toThrow("caller aborts");
    expect(songOf(await owner.browser.get(`/songs/${song.id}`)).title).not.toBe("Rolled back");
    const versionsAfter = versionPage.parse(
      (await owner.browser.get(`/songs/${song.id}/versions`)).body,
    );
    expect(versionsAfter.items).toHaveLength(versionsBefore.items.length);
  });
});

describe("J-SONG-08 take snapshots", () => {
  it("dedupes, pins, and refuses to delete a pinned version", async () => {
    const song = await createSong(owner);
    await saveDraft(owner, song.id, 0, draftOf(["recorded line"]));
    const songs = songsModule(ctx.core);
    const first = await songs.snapshotVersion(owner.id, song.id, "take");
    const second = await songs.snapshotVersion(owner.id, song.id, "take");
    expect(second).toEqual(first);
    const pinned = versionSummary.parse(
      (await owner.browser.get(`/songs/${song.id}/versions/${first.version_id}`)).body,
    );
    expect(pinned).toMatchObject({ reason: "take", pinned_by_take: true });
    expectProblem(
      await owner.browser.delete(`/songs/${song.id}/versions/${first.version_id}`),
      409,
      "version_in_use",
    );
    const otherSong = await createSong(owner);
    await expect(songs.pinVersion(owner.id, otherSong.id, first.version_id)).rejects.toThrow(
      AppError,
    );
  });
});

describe("J-SONG-09 rolling retention", () => {
  it("keeps the newest 50 rolling versions and every named one", async () => {
    const song = await createSong(owner);
    await saveDraft(owner, song.id, 0, draftOf(["version A"]));
    const a = versionSummary.parse(
      (await owner.browser.post(`/songs/${song.id}/versions`, { name: "A", base_revision: 1 }))
        .body,
    );
    await saveDraft(owner, song.id, 1, draftOf(["version B"]));
    const b = versionSummary.parse(
      (await owner.browser.post(`/songs/${song.id}/versions`, { name: "B", base_revision: 2 }))
        .body,
    );
    let revision = 2;
    for (let index = 0; index < 55; index += 1) {
      const target = index % 2 === 0 ? a : b;
      const response = await songsModule(ctx.core).versions.restore(
        owner.id,
        song.id,
        target.id,
        revision,
      );
      revision = response.revision;
    }
    const rolling = await ctx.db.collection("song_versions").countDocuments({
      song_id: new Types.ObjectId(song.id),
      name: null,
      pinned_by_take: false,
    });
    expect(rolling).toBe(50);
    const named = await ctx.db.collection("song_versions").countDocuments({
      song_id: new Types.ObjectId(song.id),
      name: { $ne: null },
    });
    expect(named).toBe(2);
  });
});

describe("J-SONG-10 history", () => {
  it("merges every source newest first and pages to the end without gaps", async () => {
    const song = await createSong(owner);
    await saveDraft(owner, song.id, 0, draftOf(["history line"]));
    await owner.browser.post(`/songs/${song.id}/versions`, { name: "Named", base_revision: 1 });
    await owner.browser.patch(`/songs/${song.id}`, { status: "recording" });
    const sharedAt = new Date().toISOString();
    const takes: HistoryEvent[] = [];
    for (let index = 0; index < 2; index += 1) {
      const id = new Types.ObjectId().toHexString();
      takes.push({
        type: "take",
        id,
        at: sharedAt,
        take_id: id,
        name: `Take ${String(index + 1)}`,
        role: "main",
        duration_ms: 60_000,
        status: "ready",
      });
    }
    takes.sort((x, y) => (x.id < y.id ? 1 : -1));
    takeEvents.set(song.id, takes);

    const all = historyPage.parse(
      (await owner.browser.get(`/songs/${song.id}/history?limit=50`)).body,
    );
    const seen: string[] = [];
    let cursor: string | null = null;
    do {
      const query: string = cursor === null ? "" : `&cursor=${encodeURIComponent(cursor)}`;
      const page = historyPage.parse(
        (await owner.browser.get(`/songs/${song.id}/history?limit=3${query}`)).body,
      );
      seen.push(...page.items.map((item) => item.id));
      cursor = page.next_cursor;
    } while (cursor !== null);
    expect(seen).toEqual(all.items.map((item) => item.id));
    expect(new Set(seen).size).toBe(seen.length);
    expect(new Set(all.items.map((item) => item.type))).toEqual(
      new Set(["created", "status", "version", "take"]),
    );
    const times = all.items.map((item) => new Date(item.at).getTime());
    expect([...times].sort((x, y) => y - x)).toEqual(times);

    const filtered = historyPage.parse(
      (await owner.browser.get(`/songs/${song.id}/history?types=version,take`)).body,
    );
    expect(new Set(filtered.items.map((item) => item.type))).toEqual(new Set(["version", "take"]));
    expectProblem(await other.browser.get(`/songs/${song.id}/history`), 404, "not_found");
  });
});

describe("J-SONG-14 beat link", () => {
  it("links the artist's ready beat and refuses others", async () => {
    const song = await createSong(owner);
    const ready = fakeBeat(owner.id, "ready");
    const linked = songOf(await owner.browser.patch(`/songs/${song.id}`, { beat_id: ready }));
    expect(linked.beat).toMatchObject({ id: ready, bpm: 92 });
    expect(linked.next_step).toBe("describe_idea");

    const foreign = fakeBeat(other.id, "ready");
    for (const beatId of [foreign, new Types.ObjectId().toHexString()]) {
      expectProblem(
        await owner.browser.patch(`/songs/${song.id}`, { beat_id: beatId }),
        404,
        "beat_not_found",
      );
    }
    for (const status of ["archived", "not_ready"] as const) {
      const beatId = fakeBeat(owner.id, status);
      expectProblem(
        await owner.browser.patch(`/songs/${song.id}`, { beat_id: beatId }),
        409,
        "beat_unavailable",
      );
    }
    expect(songOf(await owner.browser.get(`/songs/${song.id}`)).beat?.id).toBe(ready);

    const songs = songsModule(ctx.core);
    const archivedSong = await createSong(owner);
    await owner.browser.patch(`/songs/${archivedSong.id}`, { beat_id: ready, archived: true });
    const unknown = new Types.ObjectId().toHexString();
    const counts = await songs.countSongsByBeat(owner.id, [ready, unknown]);
    expect(Object.fromEntries(counts)).toEqual({ [ready]: 2, [unknown]: 0 });
    expect(await songs.clearBeatReferences(owner.id, ready)).toBe(2);
    expect(songOf(await owner.browser.get(`/songs/${song.id}`)).beat).toBeNull();
    const unlinked = songOf(await owner.browser.patch(`/songs/${song.id}`, { beat_id: null }));
    expect(unlinked.beat).toBeNull();
  });
});

describe("J-SONG-16 account deletion", () => {
  it("removes one artist's songs and versions only", async () => {
    const a = await newArtist(ctx);
    const b = await newArtist(ctx);
    const songA = await createSong(a);
    const songB = await createSong(b);
    await saveDraft(a, songA.id, 0, draftOf(["a"]));
    await a.browser.post(`/songs/${songA.id}/versions`, { name: "A", base_revision: 1 });
    await songsModule(ctx.core).deleteAllForUser(a.id);
    expect(
      await ctx.db.collection("songs").countDocuments({ owner_id: new Types.ObjectId(a.id) }),
    ).toBe(0);
    expect(
      await ctx.db
        .collection("song_versions")
        .countDocuments({ owner_id: new Types.ObjectId(a.id) }),
    ).toBe(0);
    expect(songOf(await b.browser.get(`/songs/${songB.id}`)).id).toBe(songB.id);
  });
});

describe("J-SONG-17 limits", () => {
  it("answers 429 with Retry-After past 120 draft saves a minute", async () => {
    const artist = await newArtist(ctx);
    const song = await createSong(artist);
    let revision = 0;
    for (let index = 0; index < 120; index += 1) {
      const response = await saveDraft(
        artist,
        song.id,
        revision,
        draftOf([`line ${String(index)}`]),
      );
      expect(response.status).toBe(200);
      revision += 1;
    }
    const limited = await saveDraft(artist, song.id, revision, draftOf(["one too many"]));
    expectProblem(limited, 429, "rate_limited");
    expect(limited.headers["retry-after"]).toBeDefined();
  });
});
