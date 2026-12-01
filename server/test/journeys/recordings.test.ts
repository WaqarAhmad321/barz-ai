import { Types } from "mongoose";
import { afterAll, afterEach, beforeAll, describe, expect, it } from "vitest";
import {
  dashboardSummary,
  mix as mixContract,
  historyPage,
  songDetail,
  take as takeSchema,
  takeCreated,
  takePage,
  versionPage,
} from "@barz/shared";
import { AudioUnavailableError } from "../../src/core/integrations/audio-service.js";
import { recordingsModule } from "../../src/modules/recordings/index.js";
import { expectProblem, signUpAndSignIn, type AuthTestApp } from "./auth.harness.js";
import { installAudioFakes, readyBeat } from "./beats.harness.js";
import { installMixFakes } from "./mix.harness.js";
import { buildSongsTestApp, createSong, draftOf, newArtist, saveDraft } from "./songs.harness.js";
import { postTake, recordedMetadata, uploadedMetadata, uploadTake } from "./takes.harness.js";

let ctx: AuthTestApp;
beforeAll(async () => {
  ctx = await buildSongsTestApp();
  installAudioFakes(ctx);
  installMixFakes(ctx);
});

afterEach(async () => {
  await ctx.core.jobs.runUntilIdle();
});

afterAll(async () => {
  await ctx.close();
});

async function songWithLyrics(artist: Awaited<ReturnType<typeof newArtist>>) {
  const song = await createSong(artist, { title: "Jeet Pe" });
  await saveDraft(
    artist,
    song.id,
    song.revision,
    draftOf(["Raaste mushkil the", "Haar ke baad hi jeet"]),
  );
  return song;
}

describe("J-REC-01 save a recorded take", () => {
  it("creates, pins the lyrics, marks the song and processes the take", async () => {
    const artist = await newArtist(ctx);
    const beat = await readyBeat(ctx, artist, 90);
    const song = await songWithLyrics(artist);
    const response = await postTake(
      artist,
      song.id,
      recordedMetadata({ beatId: beat.id }),
      "rec-key-0001",
    );
    expect(response.status).toBe(201);
    const created = takeCreated.parse(response.body);
    expect(response.headers.location).toBe(`/api/v1/takes/${created.id}`);
    expect(created).toMatchObject({
      source: "recorded",
      status: "processing",
      take_number: 1,
      name: "Take 1",
      role: "main",
      lyrics_changed_during_recording: false,
      offset_ms: 2667 - 38,
    });
    expect(created.lyric_version_id).not.toBeNull();
    expect(
      songDetail.parse((await artist.browser.get(`/songs/${song.id}`)).body).progress,
    ).toBeGreaterThan(0);
    await ctx.core.jobs.runUntilIdle();
    const ready = takeSchema.parse((await artist.browser.get(`/takes/${created.id}`)).body);
    expect(ready.status).toBe("ready");
    expect(ready.files.processing_id).not.toBeNull();

    expectProblem(await ctx.agent().get(`/songs/${song.id}/takes`), 401, "unauthenticated");
    const unverified = await signUpAndSignIn(ctx, `unverified-${song.id}@example.com`);
    expectProblem(await unverified.get(`/songs/${song.id}/takes`), 403, "email_not_verified");
    const other = await newArtist(ctx);
    expectProblem(await postTake(other, song.id, uploadedMetadata()), 404, "not_found");
    expectProblem(await other.browser.get(`/takes/${created.id}`), 404, "not_found");
  });
});

describe("J-REC-02 idempotent replay", () => {
  it("returns the same take for the same key, and refuses the key on another song", async () => {
    const artist = await newArtist(ctx);
    const song = await createSong(artist);
    const first = takeCreated.parse(
      (await postTake(artist, song.id, uploadedMetadata(), "same-key-01")).body,
    );
    const again = await postTake(artist, song.id, uploadedMetadata(), "same-key-01");
    expect(again.status).toBe(201);
    expect(takeCreated.parse(again.body).id).toBe(first.id);
    expect(
      takePage.parse((await artist.browser.get(`/songs/${song.id}/takes`)).body).items,
    ).toHaveLength(1);
    const otherSong = await createSong(artist);
    expectProblem(
      await postTake(artist, otherSong.id, uploadedMetadata(), "same-key-01"),
      422,
      "idempotency_key_reused",
    );
  });
});

describe("J-REC-03 upload rejections", () => {
  it("refuses a missing file, bad metadata and a non-audio file", async () => {
    const artist = await newArtist(ctx);
    const song = await createSong(artist);
    expectProblem(
      await artist.browser.postForm(`/songs/${song.id}/takes`, { metadata: uploadedMetadata() }),
      400,
      "upload_missing",
    );
    const bad = await postTake(
      artist,
      song.id,
      JSON.stringify({ source: "uploaded", role: "lead" }),
    );
    expectProblem(bad, 400, "validation_failed");
    expectProblem(
      await postTake(artist, song.id, `{"source":"uploaded","x":"${"y".repeat(2100)}"}`),
      400,
      "validation_failed",
    );
    const text = Buffer.from("these are words, not a vocal take at all");
    expectProblem(
      await artist.browser.postFile(`/songs/${song.id}/takes`, text, "vocal.mp3", "audio/mpeg", {
        metadata: uploadedMetadata(),
      }),
      415,
      "unsupported_audio_format",
    );
    expectProblem(
      await postTake(
        artist,
        song.id,
        uploadedMetadata({ beatId: new Types.ObjectId().toHexString() }),
      ),
      404,
      "beat_not_found",
    );
  });
});

describe("J-REC-04 upload timing hints", () => {
  it("anchors at 0, or drops the beat when there is none", async () => {
    const artist = await newArtist(ctx);
    const beat = await readyBeat(ctx, artist);
    const song = await createSong(artist);
    const starts = await uploadTake(artist, song.id, { beatId: beat.id });
    expect(starts).toMatchObject({
      source: "uploaded",
      beat_id: beat.id,
      timing: { beat_anchor_ms: 0, latency_source: "none" },
      offset_ms: 0,
    });
    const none = await uploadTake(artist, song.id, { beatId: beat.id, timingHint: "no_beat" });
    expect(none.beat_id).toBeNull();
    const contains = await uploadTake(artist, song.id, {
      beatId: beat.id,
      timingHint: "contains_beat",
    });
    const takes = recordingsModule(ctx.core).takes;
    await takes.applyMeasuredAnchor(artist.id, contains.id, 1250, 0.9);
    expect(
      takeSchema.parse((await artist.browser.get(`/takes/${contains.id}`)).body).timing
        .beat_anchor_ms,
    ).toBe(1250);
    await takes.applyMeasuredAnchor(artist.id, starts.id, 900, 0.5);
    expect(
      takeSchema.parse((await artist.browser.get(`/takes/${starts.id}`)).body).timing
        .beat_anchor_ms,
    ).toBe(0);
  });
});

describe("J-REC-05 list and filter", () => {
  it("lists by role and best, sorts both ways and pages without gaps", async () => {
    const artist = await newArtist(ctx);
    const song = await createSong(artist);
    const main = await uploadTake(artist, song.id);
    const double = await uploadTake(artist, song.id, { role: "double" });
    const adlib = await uploadTake(artist, song.id, { role: "adlib" });
    await artist.browser.patch(`/takes/${main.id}`, { is_best: true, name: "Zed take" });
    const ids = async (query: string) =>
      takePage
        .parse((await artist.browser.get(`/songs/${song.id}/takes?${query}`)).body)
        .items.map((item) => item.id);
    expect(await ids("role=double")).toEqual([double.id]);
    expect(await ids("best=true")).toEqual([main.id]);
    expect(await ids("sort=name&order=asc")).toEqual([double.id, adlib.id, main.id]);
    expect(await ids("sort=name&order=desc")).toEqual([main.id, adlib.id, double.id]);
    const first = takePage.parse(
      (await artist.browser.get(`/songs/${song.id}/takes?limit=2&sort=name&order=asc`)).body,
    );
    const second = takePage.parse(
      (
        await artist.browser.get(
          `/songs/${song.id}/takes?limit=2&sort=name&order=asc&cursor=${first.next_cursor ?? ""}`,
        )
      ).body,
    );
    expect([...first.items, ...second.items].map((item) => item.id)).toEqual([
      double.id,
      adlib.id,
      main.id,
    ]);
    expect(first.items[0]?.analysis).toMatchObject({ status: "pending" });
    expectProblem(
      await artist.browser.get(`/songs/${song.id}/takes?sort=loudness`),
      400,
      "validation_failed",
    );
    const other = await newArtist(ctx);
    expectProblem(await other.browser.get(`/songs/${song.id}/takes`), 404, "not_found");
  });
});

describe("J-REC-06 edit, best and nudge", () => {
  it("edits details, keeps one best per role, nudges and re-pins lyrics", async () => {
    const artist = await newArtist(ctx);
    const beat = await readyBeat(ctx, artist);
    const song = await songWithLyrics(artist);
    const a = takeCreated.parse(
      (await postTake(artist, song.id, recordedMetadata({ beatId: beat.id }))).body,
    );
    const b = await uploadTake(artist, song.id);
    const renamed = await artist.browser.patch(`/takes/${a.id}`, {
      name: "Keeper",
      notes: "Tight second verse",
    });
    expect(renamed.body).toMatchObject({ name: "Keeper", notes: "Tight second verse" });
    await artist.browser.patch(`/takes/${a.id}`, { is_best: true });
    await artist.browser.patch(`/takes/${b.id}`, { is_best: true });
    const best = takePage.parse(
      (await artist.browser.get(`/songs/${song.id}/takes?best=true`)).body,
    );
    expect(best.items.map((item) => item.id)).toEqual([b.id]);

    expectProblem(
      await artist.browser.patch(`/takes/${a.id}`, { nudge_ms: 2001 }),
      400,
      "validation_failed",
    );
    const nudged = takeSchema.parse(
      (await artist.browser.patch(`/takes/${a.id}`, { nudge_ms: -38 })).body,
    );
    expect(nudged.offset_ms).toBe(a.offset_ms - 38);
    expectProblem(
      await artist.browser.patch(`/takes/${a.id}`, { beat_id: null }),
      400,
      "beat_fixed_for_recorded_take",
    );

    await artist.browser.post(`/songs/${song.id}/versions`, {
      name: "Second draft",
      base_revision: 1,
    });
    const versions = versionPage.parse(
      (await artist.browser.get(`/songs/${song.id}/versions`)).body,
    );
    const named = versions.items.find((item) => item.name === "Second draft");
    const repinned = await artist.browser.patch(`/takes/${a.id}`, { lyric_version_id: named?.id });
    expect(repinned.body).toMatchObject({ lyric_version_id: named?.id });
    const otherSong = await songWithLyrics(artist);
    await artist.browser.post(`/songs/${otherSong.id}/versions`, {
      name: "Elsewhere",
      base_revision: 1,
    });
    const foreign = versionPage.parse(
      (await artist.browser.get(`/songs/${otherSong.id}/versions`)).body,
    ).items[0];
    expectProblem(
      await artist.browser.patch(`/takes/${a.id}`, { lyric_version_id: foreign?.id }),
      404,
      "not_found",
    );
    const moved = await artist.browser.patch(`/takes/${b.id}`, { beat_id: beat.id });
    expect(moved.body).toMatchObject({ beat_id: beat.id });
  });
});

describe("J-REC-07 lyrics changed during recording", () => {
  it("flags a take recorded against an older draft", async () => {
    const artist = await newArtist(ctx);
    const song = await songWithLyrics(artist);
    const created = takeCreated.parse(
      (await postTake(artist, song.id, recordedMetadata({ draftRevision: 0 }))).body,
    );
    expect(created.lyrics_changed_during_recording).toBe(true);
  });
});

describe("J-REC-08 delete", () => {
  it("protects takes in a mix, removes everything else, and keeps the milestone right", async () => {
    const artist = await newArtist(ctx);
    const song = await createSong(artist);
    const inMix = await uploadTake(artist, song.id);
    await ctx.core.jobs.runUntilIdle();
    const created = await artist.browser.post(`/songs/${song.id}/mix`, { take_ids: [inMix.id] });
    expect(created.status).toBe(201);
    const mix = mixContract.parse(created.body);
    expectProblem(await artist.browser.delete(`/takes/${inMix.id}`), 409, "take_in_mix");
    const track = mix.tracks[0]?.id ?? "";
    expect(
      (
        await artist.browser.delete(`/songs/${song.id}/mix/tracks/${track}`, {
          "If-Match": `"${String(mix.revision)}"`,
        })
      ).status,
    ).toBe(204);

    const other = await newArtist(ctx);
    expect((await other.browser.delete(`/takes/${inMix.id}`)).status).toBe(204);
    expect((await artist.browser.get(`/takes/${inMix.id}`)).status).toBe(200);
    await ctx.core.jobs.runUntilIdle();
    expect((await artist.browser.delete(`/takes/${inMix.id}`)).status).toBe(204);
    const after = mixContract.parse((await artist.browser.get(`/songs/${song.id}/mix`)).body);
    expect(after.tracks).toEqual([]);
    expectProblem(await artist.browser.get(`/takes/${inMix.id}`), 404, "not_found");
    expect((await artist.browser.delete(`/takes/${inMix.id}`)).status).toBe(204);
    expect(
      await ctx.db
        .collection("files")
        .countDocuments({ owner_id: new Types.ObjectId(artist.id), kind: "take" }),
    ).toBe(0);
    const song2 = songDetail.parse((await artist.browser.get(`/songs/${song.id}`)).body);
    expect(song2.next_step).not.toBe("mix");
  });
});

describe("J-REC-09 retry processing", () => {
  it("retries a transient ingest failure", async () => {
    const artist = await newArtist(ctx);
    const song = await createSong(artist);
    ctx.fakes.audio.respond(
      "/v1/ingest/audio",
      new AudioUnavailableError(),
      new AudioUnavailableError(),
      new AudioUnavailableError(),
    );
    const flaky = await uploadTake(artist, song.id);
    for (let attempt = 0; attempt < 3; attempt += 1) {
      await ctx.core.jobs.runUntilIdle();
      ctx.fakes.clock.advance(10 * 60_000);
    }
    await ctx.core.jobs.runUntilIdle();
    expect(takeSchema.parse((await artist.browser.get(`/takes/${flaky.id}`)).body)).toMatchObject({
      status: "failed",
      failure_code: "ingest_failed",
    });
    expect((await artist.browser.post(`/takes/${flaky.id}/processing`)).status).toBe(202);
    await ctx.core.jobs.runUntilIdle();
    expect(takeSchema.parse((await artist.browser.get(`/takes/${flaky.id}`)).body).status).toBe(
      "ready",
    );
    expectProblem(await artist.browser.post(`/takes/${flaky.id}/processing`), 409, "not_retryable");
  });
});

describe("J-REC-10 song and account deletion", () => {
  it("removes takes and their files", async () => {
    const artist = await newArtist(ctx);
    const song = await createSong(artist);
    await uploadTake(artist, song.id);
    await recordingsModule(ctx.core).takes.deleteAllForUser(artist.id);
    const owner = new Types.ObjectId(artist.id);
    expect(await ctx.db.collection("takes").countDocuments({ owner_id: owner })).toBe(0);
    expect(await ctx.db.collection("files").countDocuments({ owner_id: owner, kind: "take" })).toBe(
      0,
    );
  });
});

describe("J-REC-11 the dashboard and history see takes", () => {
  it("counts the artist's takes and lists them in the song history", async () => {
    const artist = await newArtist(ctx);
    const song = await createSong(artist);
    const created = await uploadTake(artist, song.id);
    const dashboard = dashboardSummary.parse((await artist.browser.get("/dashboard")).body);
    expect(dashboard.stats.takes_recorded).toBe(1);
    const history = historyPage.parse(
      (await artist.browser.get(`/songs/${song.id}/history?types=take`)).body,
    );
    expect(history.items.map((item) => item.id)).toEqual([created.id]);
  });
});
