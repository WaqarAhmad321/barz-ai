import { Types } from "mongoose";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import {
  draftSaved,
  restoreResult,
  songPatchResult,
  versionDetail,
  versionPage,
  versionSummary,
} from "@barz/shared";
import { songsModule } from "../../src/modules/songs/index.js";
import { indexesMissingFromDatabase } from "../support/indexes.js";
import {
  errorsOf,
  expectProblem,
  fieldOf,
  signUpAndSignIn,
  type AuthTestApp,
} from "./auth.harness.js";
import {
  buildSongsTestApp,
  createSong,
  currentDraft,
  draftOf,
  newArtist,
  saveDraft,
  songOf,
  type Artist,
} from "./songs.harness.js";

let ctx: AuthTestApp;
let owner: Artist;
let other: Artist;

beforeAll(async () => {
  ctx = await buildSongsTestApp();
  owner = await newArtist(ctx);
  other = await newArtist(ctx);
});

afterAll(async () => {
  await ctx.close();
});

describe("J-SONG-01 create and open", () => {
  it("creates with defaults, opens, and refuses anonymous, unverified and other artists", async () => {
    expect(await indexesMissingFromDatabase(ctx.db)).toEqual([]);
    expectProblem(await ctx.agent().post("/songs", {}), 401, "unauthenticated");
    const unverified = await signUpAndSignIn(ctx, "unverified-writer@example.com");
    expectProblem(await unverified.post("/songs", {}), 403, "email_not_verified");

    const response = await owner.browser.post("/songs", {});
    expect(response.status).toBe(201);
    const song = songOf(response);
    expect(response.headers.location).toBe(`/api/v1/songs/${song.id}`);
    expect(song).toMatchObject({
      title: "Untitled song",
      status: "idea",
      status_source: "auto",
      revision: 0,
      progress: 0,
      next_step: "describe_idea",
      brief: { language_mix: { languages: ["roman_urdu", "english"], balance: "balanced" } },
    });
    expect(songOf(await owner.browser.get(`/songs/${song.id}`))).toEqual(song);
    expect(await currentDraft(owner, song.id)).toMatchObject({
      draft: { sections: [] },
      revision: 0,
      draft_updated_at: null,
    });

    expectProblem(await other.browser.get(`/songs/${song.id}`), 404, "not_found");
    expectProblem(await other.browser.get(`/songs/${song.id}/draft`), 404, "not_found");
    expectProblem(await owner.browser.get("/songs/not-an-id"), 404, "not_found");
  });

  it("saves the title and theme as sent and names each bad field", async () => {
    const song = await createSong(owner, {
      title: "  Raat ka safar  ",
      brief: { theme: "Karachi at night", moods: ["dark", "chill"] },
    });
    expect(song.title).toBe("Raat ka safar");
    expect(song.brief).toMatchObject({ theme: "Karachi at night", moods: ["dark", "chill"] });
    expect(song.progress).toBe(10);

    const bad = await owner.browser.post("/songs", {
      title: "x".repeat(121),
      brief: { moods: ["angry"], bpm_min: 120, bpm_max: 90 },
    });
    expectProblem(bad, 400, "validation_failed");
    expect(Object.keys(errorsOf(bad))).toEqual(expect.arrayContaining(["title", "brief.moods.0"]));
    const tooMany = await owner.browser.post("/songs", {
      brief: { moods: ["dark", "chill", "hype", "romantic"] },
    });
    expectProblem(tooMany, 400, "validation_failed");
    const order = await owner.browser.post("/songs", { brief: { bpm_min: 120, bpm_max: 90 } });
    expect(Object.keys(errorsOf(order))).toContain("brief.bpm_min");
  });

  it("stops at 500 songs", async () => {
    const artist = await newArtist(ctx);
    const now = new Date();
    await ctx.db.collection("songs").insertMany(
      Array.from({ length: 500 }, () => ({
        owner_id: new Types.ObjectId(artist.id),
        title: "Seeded",
        deleted_at: null,
        created_at: now,
      })),
    );
    expectProblem(await artist.browser.post("/songs", {}), 409, "song_limit_reached");
  });
});

describe("J-SONG-02 brief and status", () => {
  it("patches brief fields one at a time and keeps the rest", async () => {
    const song = await createSong(owner, { brief: { theme: "Old theme", tone: "Hopeful" } });
    const notes = await owner.browser.patch(`/songs/${song.id}`, { brief: { notes: "Hook idea" } });
    expect(notes.status).toBe(200);
    expect(songOf(notes).brief).toMatchObject({
      theme: "Old theme",
      tone: "Hopeful",
      notes: "Hook idea",
    });
    const cleared = songOf(
      await owner.browser.patch(`/songs/${song.id}`, { brief: { theme: null } }),
    );
    expect(cleared.brief).toMatchObject({ theme: null, tone: "Hopeful", notes: "Hook idea" });

    await owner.browser.patch(`/songs/${song.id}`, { brief: { bpm_min: 90 } });
    const reversed = await owner.browser.patch(`/songs/${song.id}`, { brief: { bpm_max: 80 } });
    expectProblem(reversed, 400, "validation_failed");
    expect(Object.keys(errorsOf(reversed))).toEqual(["brief.bpm_min"]);
    expectProblem(
      await owner.browser.patch(`/songs/${song.id}`, { status: "done" }),
      400,
      "validation_failed",
    );
    expectProblem(
      await other.browser.patch(`/songs/${song.id}`, { title: "Mine now" }),
      404,
      "not_found",
    );
  });

  it("moves status automatically until the artist sets it, and saves a Finished version", async () => {
    const song = await createSong(owner);
    expect((await saveDraft(owner, song.id, 0, draftOf(["Pehli line"]))).status).toBe(200);
    expect(songOf(await owner.browser.get(`/songs/${song.id}`)).status).toBe("writing");

    const songs = songsModule(ctx.core);
    await songs.setSongMilestones(owner.id, song.id, { has_main_take: true });
    const recording = songOf(await owner.browser.get(`/songs/${song.id}`));
    expect(recording).toMatchObject({ status: "recording", milestones: { has_main_take: true } });

    const manual = songOf(await owner.browser.patch(`/songs/${song.id}`, { status: "idea" }));
    expect(manual).toMatchObject({ status: "idea", status_source: "artist" });
    await songs.setSongMilestones(owner.id, song.id, { has_mix: true });
    expect(songOf(await owner.browser.get(`/songs/${song.id}`)).status).toBe("idea");

    const finished = songPatchResult.parse(
      (await owner.browser.patch(`/songs/${song.id}`, { status: "finished" })).body,
    );
    expect(finished).toMatchObject({ status: "finished", progress: 100, next_step: null });
    expect(finished.finished_version_id).toEqual(expect.any(String));
    const version = versionDetail.parse(
      (
        await owner.browser.get(
          `/songs/${song.id}/versions/${String(finished.finished_version_id)}`,
        )
      ).body,
    );
    expect(version).toMatchObject({ name: "Finished", reason: "finished" });
  });
});

describe("J-SONG-03 autosave", () => {
  it("saves at the current revision and answers a stale base with the current draft", async () => {
    const song = await createSong(owner);
    const draft = draftOf(["Raat ki baat hai", "", "Dil ki baat"], []);
    const saved = await saveDraft(owner, song.id, 0, draft);
    expect(saved.status).toBe(200);
    expect(draftSaved.parse(saved.body)).toMatchObject({
      revision: 1,
      stats: { section_count: 2, bar_count: 2, word_count: 7 },
    });
    expect((await currentDraft(owner, song.id)).draft).toEqual(draft);

    const stale = await saveDraft(owner, song.id, 0, draftOf(["Something else"]));
    expectProblem(stale, 409, "revision_conflict");
    expect(fieldOf(stale, "current")).toMatchObject({ revision: 1, draft });
    expect((await currentDraft(owner, song.id)).revision).toBe(1);
    expectProblem(await saveDraft(other, song.id, 1, draft), 404, "not_found");
  });

  it("refuses drafts past their bounds and keeps Urdu script byte for byte", async () => {
    const song = await createSong(owner);
    const tooManyBars = draftOf(
      ...Array.from({ length: 7 }, (_, s) =>
        Array.from({ length: s < 6 ? 64 : 17 }, (__, b) => `bar ${String(b)}`),
      ),
    );
    expectProblem(await saveDraft(owner, song.id, 0, tooManyBars), 400, "validation_failed");
    const longBar = await saveDraft(owner, song.id, 0, draftOf(["x".repeat(301)]));
    expectProblem(longBar, 400, "validation_failed");
    expect(Object.keys(errorsOf(longBar))).toEqual(["draft.sections.0.bars.0.text"]);
    const tooMuchText = draftOf(
      ...[64, 64, 64, 9].map((bars) => Array.from({ length: bars }, () => "y".repeat(300))),
    );
    expectProblem(await saveDraft(owner, song.id, 0, tooMuchText), 400, "validation_failed");
    const duplicate = draftOf(["one", "two"]);
    const [section] = duplicate.sections;
    if (section?.bars[1] !== undefined) {
      section.bars[1].id = section.bars[0]?.id ?? "";
    }
    expectProblem(await saveDraft(owner, song.id, 0, duplicate), 400, "validation_failed");
    expectProblem(
      await saveDraft(owner, song.id, 0, draftOf(["line one\nline two"])),
      400,
      "validation_failed",
    );
    const huge = await owner.browser.put(`/songs/${song.id}/draft`, {
      base_revision: 0,
      draft: draftOf(["z".repeat(300_000)]),
    });
    expectProblem(huge, 413, "payload_too_large");

    const urdu = draftOf(["دل کی بات ہے یہ", "Raat ki baat, دل کی بات"]);
    expect((await saveDraft(owner, song.id, 0, urdu)).status).toBe(200);
    expect((await currentDraft(owner, song.id)).draft).toEqual(urdu);
    const allUrdu = draftOf(
      ...Array.from({ length: 4 }, () => Array.from({ length: 50 }, () => "ب".repeat(300))),
    );
    expect((await saveDraft(owner, song.id, 1, allUrdu)).status).toBe(200);
  });
});

describe("J-SONG-04 two tabs", () => {
  it("lets the second tab save its merged draft on the new revision", async () => {
    const song = await createSong(owner);
    await saveDraft(owner, song.id, 0, draftOf(["shared line", "second line"]));
    const tabA = draftOf(["shared line edited by A", "second line"]);
    const tabB = draftOf(["shared line", "second line edited by B"]);
    expect((await saveDraft(owner, song.id, 1, tabA)).status).toBe(200);
    expectProblem(await saveDraft(owner, song.id, 1, tabB), 409, "revision_conflict");
    const merged = draftOf(["shared line edited by A", "second line edited by B"]);
    expect((await saveDraft(owner, song.id, 2, merged)).status).toBe(200);
    expect((await currentDraft(owner, song.id)).draft).toEqual(merged);
  });
});

describe("J-SONG-05 named versions", () => {
  it("saves, lists, renames and deletes versions, guarded by the revision", async () => {
    const song = await createSong(owner);
    await saveDraft(owner, song.id, 0, draftOf(["first take on it"]));
    const stale = await owner.browser.post(`/songs/${song.id}/versions`, {
      name: "First",
      base_revision: 0,
    });
    expectProblem(stale, 409, "revision_conflict");
    expect(fieldOf(stale, "current")).toEqual({ revision: 1 });

    const first = await owner.browser.post(`/songs/${song.id}/versions`, {
      name: "First",
      base_revision: 1,
    });
    expect(first.status).toBe(201);
    const v1 = versionSummary.parse(first.body);
    expect(first.headers.location).toBe(`/api/v1/songs/${song.id}/versions/${v1.id}`);
    expect(v1).toMatchObject({ number: 1, name: "First", reason: "manual" });
    await saveDraft(owner, song.id, 1, draftOf(["second take on it"]));
    const v2 = versionSummary.parse(
      (await owner.browser.post(`/songs/${song.id}/versions`, { name: "Second", base_revision: 2 }))
        .body,
    );

    const page1 = versionPage.parse(
      (await owner.browser.get(`/songs/${song.id}/versions?limit=1`)).body,
    );
    expect(page1.items.map((v) => v.number)).toEqual([2]);
    const cursor = encodeURIComponent(String(page1.next_cursor));
    const page2 = versionPage.parse(
      (await owner.browser.get(`/songs/${song.id}/versions?limit=1&cursor=${cursor}`)).body,
    );
    expect(page2).toMatchObject({ items: [{ number: 1 }], next_cursor: null });

    const one = versionDetail.parse(
      (await owner.browser.get(`/songs/${song.id}/versions/${v1.id}`)).body,
    );
    expect(one.draft).toEqual(draftOf(["first take on it"]));
    const renamed = await owner.browser.patch(`/songs/${song.id}/versions/${v1.id}`, {
      name: "Original",
    });
    expect(versionSummary.parse(renamed.body).name).toBe("Original");
    expectProblem(
      await owner.browser.patch(`/songs/${song.id}/versions/${v1.id}`, { name: null }),
      400,
      "validation_failed",
    );

    const otherSong = await createSong(owner);
    expectProblem(
      await owner.browser.get(`/songs/${otherSong.id}/versions/${v2.id}`),
      404,
      "not_found",
    );
    expect((await owner.browser.delete(`/songs/${song.id}/versions/${v2.id}`)).status).toBe(204);
    expectProblem(await owner.browser.get(`/songs/${song.id}/versions/${v2.id}`), 404, "not_found");
    expectProblem(await other.browser.get(`/songs/${song.id}/versions`), 404, "not_found");
  });

  it("stops at 200 named versions", async () => {
    const song = await createSong(owner);
    const now = new Date();
    await ctx.db.collection("song_versions").insertMany(
      Array.from({ length: 200 }, (_, index) => ({
        owner_id: new Types.ObjectId(owner.id),
        song_id: new Types.ObjectId(song.id),
        number: index + 1,
        name: `Seeded ${String(index)}`,
        reason: "manual",
        pinned_by_take: false,
        created_at: now,
      })),
    );
    await ctx.db
      .collection("songs")
      .updateOne({ _id: new Types.ObjectId(song.id) }, { $set: { version_seq: 200 } });
    expectProblem(
      await owner.browser.post(`/songs/${song.id}/versions`, {
        name: "One more",
        base_revision: 0,
      }),
      409,
      "version_limit_reached",
    );
  });
});

describe("J-SONG-06 restore", () => {
  it("restores a version and keeps the current lyrics as a before_restore version", async () => {
    const song = await createSong(owner);
    const original = draftOf(["the line I liked"]);
    await saveDraft(owner, song.id, 0, original);
    const v1 = versionSummary.parse(
      (await owner.browser.post(`/songs/${song.id}/versions`, { name: "Liked", base_revision: 1 }))
        .body,
    );
    const edited = draftOf(["a line I regret"]);
    await saveDraft(owner, song.id, 1, edited);

    const stale = await owner.browser.post(`/songs/${song.id}/versions/${v1.id}/restore`, {
      base_revision: 1,
    });
    expectProblem(stale, 409, "revision_conflict");
    expect((await currentDraft(owner, song.id)).draft).toEqual(edited);

    const restored = restoreResult.parse(
      (
        await owner.browser.post(`/songs/${song.id}/versions/${v1.id}/restore`, {
          base_revision: 2,
        })
      ).body,
    );
    expect(restored).toMatchObject({ draft: original, revision: 3 });
    const snapshot = versionDetail.parse(
      (await owner.browser.get(`/songs/${song.id}/versions/${restored.snapshot_version_id}`)).body,
    );
    expect(snapshot).toMatchObject({
      reason: "before_restore",
      draft: edited,
      context: { restored_from_version_id: v1.id },
    });
    expect((await currentDraft(owner, song.id)).draft).toEqual(original);
  });
});
