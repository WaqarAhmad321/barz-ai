import { Types } from "mongoose";
import { afterAll, afterEach, beforeAll, describe, expect, it } from "vitest";
import {
  beatDetail,
  STEM_RIGHTS_NOTE,
  stemSplitCreated,
  stemSplitPage,
  take as takeContract,
} from "@barz/shared";
import { z } from "zod";
import {
  AudioRejectedError,
  AudioUnavailableError,
} from "../../src/core/integrations/audio-service.js";
import { buildAuthTestApp, expectProblem, PASSWORD, type AuthTestApp } from "./auth.harness.js";
import { installAudioFakes, readyBeat } from "./beats.harness.js";
import { buildSongsTestApp, createSong, newArtist, type Artist } from "./songs.harness.js";
import {
  getJob,
  getSplit,
  installStemFakes,
  splitUploadOf,
  STEM_DURATION_MS,
  stemFileIds,
  storageKeyOf,
  uploadSplit,
} from "./stems.harness.js";
import { uploadTake } from "./takes.harness.js";

const MINUTE_MS = 60 * 1000;

let ctx: AuthTestApp;
beforeAll(async () => {
  ctx = await buildSongsTestApp();
  installAudioFakes(ctx);
  installStemFakes(ctx);
});

afterEach(async () => {
  await ctx.core.jobs.runUntilIdle();
});

afterAll(async () => {
  await ctx.close();
});

async function readySplit(artist: Artist, title?: string) {
  const created = await uploadSplit(artist, title);
  await ctx.core.jobs.runUntilIdle();
  return getSplit(artist, created.id);
}

async function readyTake(artist: Artist, beatId: string | null = null) {
  const song = await createSong(artist, { title: "Sheher" });
  const take = await uploadTake(artist, song.id, { beatId, role: "double" });
  await ctx.core.jobs.runUntilIdle();
  const ready = takeContract.parse((await artist.browser.get(`/takes/${take.id}`)).body);
  expect(ready.status).toBe("ready");
  return { song, take: ready };
}

async function splitFromTake(artist: Artist, takeId: string) {
  const response = await artist.browser.post("/stem-splits/from-take", { take_id: takeId });
  expect(response.status).toBe(201);
  const created = stemSplitCreated.parse(response.body);
  await ctx.core.jobs.runUntilIdle();
  return getSplit(artist, created.id);
}

describe("J-STEM-01 split an upload", () => {
  it("queues, splits into four streamable stems with a flow study, owner only", async () => {
    const artist = await newArtist(ctx);
    const other = await newArtist(ctx);
    const response = await splitUploadOf(artist, { title: "Raat Ka Safar" });
    expect(response.status).toBe(201);
    const created = stemSplitCreated.parse(response.body);
    expect(response.headers.location).toBe(`/api/v1/stem-splits/${created.id}`);
    expect(created).toMatchObject({
      title: "Raat Ka Safar",
      status: "queued",
      source: { kind: "upload", take_id: null, song_id: null },
      stems: null,
      flow: null,
      rights_note: STEM_RIGHTS_NOTE,
    });
    expect(created.job.status).toBe("queued");

    await ctx.core.jobs.runUntilIdle();
    const ready = await getSplit(artist, created.id);
    expect(ready.status).toBe("ready");
    expect(ready.duration_ms).toBe(STEM_DURATION_MS);
    expect((await getJob(artist, created.job.id)).status).toBe("succeeded");
    // The analysis fakes: drums at 92 BPM; vowel onsets at 570, 870, 1170 and 1470 ms over 7.2 s.
    expect(ready.flow).toEqual({
      status: "ready",
      tempo_source: "drums",
      bpm: 92,
      syllable_count: 4,
      syllables_per_beat: 0.36,
      // Offsets from the nearest sixteenth: 81, 55, 29 and 3 ms.
      pocket_ms: 42,
      tightness_ms: 26,
    });
    const splitCall = ctx.fakes.audio.calls.findLast((call) => call.path === "/v1/stems/split");
    expect(splitCall?.body).toMatchObject({
      input_key: await storageKeyOf(ctx, created.source.file_id),
      max_duration_s: 360,
    });

    const fileIds = stemFileIds(ready);
    expect(fileIds).toHaveLength(8);
    for (const fileId of fileIds) {
      expect((await artist.browser.get(`/files/${fileId}`)).status).toBe(200);
      expectProblem(await other.browser.get(`/files/${fileId}`), 404, "not_found");
      expectProblem(await ctx.agent().get(`/files/${fileId}`), 401, "unauthenticated");
    }
    expectProblem(await ctx.agent().get("/stem-splits"), 401, "unauthenticated");
    expectProblem(await ctx.agent().get(`/stem-splits/${created.id}`), 401, "unauthenticated");
  });

  it("defaults the title to the file name and refuses a bad title or a non-audio file", async () => {
    const artist = await newArtist(ctx);
    const named = stemSplitCreated.parse((await splitUploadOf(artist, {}, "Dil Ki Baat.mp3")).body);
    expect(named.title).toBe("Dil Ki Baat");
    await ctx.core.jobs.runUntilIdle();

    expectProblem(
      await splitUploadOf(artist, { title: "x".repeat(121) }),
      400,
      "validation_failed",
    );
    expectProblem(
      await artist.browser.postFile(
        "/stem-splits",
        Buffer.from("not audio at all"),
        "a.wav",
        "audio/wav",
      ),
      415,
      "unsupported_audio_format",
    );
    expectProblem(
      await artist.browser.postForm("/stem-splits", { title: "No file" }),
      400,
      "upload_missing",
    );
    expectProblem(await artist.browser.put("/stem-splits", {}), 405, "method_not_allowed");
  });
});

describe("J-STEM-02 split a take", () => {
  it("splits a ready take and refuses others' takes, processing takes and long takes", async () => {
    const artist = await newArtist(ctx);
    const other = await newArtist(ctx);
    const { song, take } = await readyTake(artist);
    const split = await splitFromTake(artist, take.id);
    expect(split).toMatchObject({
      title: take.name,
      status: "ready",
      source: { kind: "take", take_id: take.id, song_id: song.id, file_id: take.files.original_id },
    });

    expectProblem(
      await other.browser.post("/stem-splits/from-take", { take_id: take.id }),
      404,
      "not_found",
    );
    expectProblem(
      await artist.browser.post("/stem-splits/from-take", {
        take_id: new Types.ObjectId().toHexString(),
      }),
      404,
      "not_found",
    );
    expectProblem(
      await artist.browser.post("/stem-splits/from-take", { take_id: "nope" }),
      400,
      "validation_failed",
    );

    const processing = await uploadTake(artist, song.id);
    expectProblem(
      await artist.browser.post("/stem-splits/from-take", { take_id: processing.id }),
      409,
      "take_not_ready",
    );
    await ctx.core.jobs.runUntilIdle();
    await ctx.db
      .collection("takes")
      .updateOne({ _id: new Types.ObjectId(processing.id) }, { $set: { duration_ms: 361_000 } });
    expectProblem(
      await artist.browser.post("/stem-splits/from-take", { take_id: processing.id }),
      422,
      "audio_too_long",
    );
  });
});

describe("J-STEM-03 instrumental to beat", () => {
  it("mixes drums, bass and other into a stems beat, once", async () => {
    const artist = await newArtist(ctx);
    const other = await newArtist(ctx);
    const split = await readySplit(artist, "Lahore Nights");
    const response = await artist.browser.post(`/stem-splits/${split.id}/beat`, {});
    expect(response.status).toBe(202);
    const { job } = stemSplitCreated.pick({ job: true }).parse(response.body);
    await ctx.core.jobs.runUntilIdle();

    const finished = await getJob(artist, job.id);
    expect(finished.status).toBe("succeeded");
    const beatId = String(finished.result?.beat_id);
    const beat = beatDetail.parse((await artist.browser.get(`/beats/${beatId}`)).body);
    expect(beat).toMatchObject({
      title: "Lahore Nights (instrumental)",
      import_source: "stems",
      license_note: "Made from stems; only use music you have the rights to.",
      status: "ready",
    });
    const mixdown = ctx.fakes.audio.calls.findLast((call) => call.path === "/v1/stems/mixdown");
    const stems = split.stems;
    expect(stems).not.toBeNull();
    if (stems === null) return;
    expect(mixdown?.body).toMatchObject({
      input_keys: [
        await storageKeyOf(ctx, stems.drums.file_id),
        await storageKeyOf(ctx, stems.bass.file_id),
        await storageKeyOf(ctx, stems.other.file_id),
      ],
    });
    expect((await getSplit(artist, split.id)).beat_id).toBe(beatId);

    expectProblem(
      await artist.browser.post(`/stem-splits/${split.id}/beat`, {}),
      409,
      "already_converted",
    );
    expectProblem(await other.browser.post(`/stem-splits/${split.id}/beat`, {}), 404, "not_found");
    expectProblem(
      await artist.browser.post(`/stem-splits/${split.id}/beat`, { title: "" }),
      400,
      "validation_failed",
    );

    const queued = await uploadSplit(artist);
    expectProblem(
      await artist.browser.post(`/stem-splits/${queued.id}/beat`, {}),
      409,
      "split_not_ready",
    );
  });

  it("names the beat when asked and converts again once the beat is deleted", async () => {
    const artist = await newArtist(ctx);
    const split = await readySplit(artist);
    const first = await artist.browser.post(`/stem-splits/${split.id}/beat`, {
      title: "Mera Beat",
    });
    expect(first.status).toBe(202);
    await ctx.core.jobs.runUntilIdle();
    const beatId = (await getSplit(artist, split.id)).beat_id;
    expect(
      beatDetail.parse((await artist.browser.get(`/beats/${String(beatId)}`)).body).title,
    ).toBe("Mera Beat");
    expect((await artist.browser.delete(`/beats/${String(beatId)}`)).status).toBe(204);
    expect((await getSplit(artist, split.id)).beat_id).toBeNull();
    const listed = stemSplitPage.parse((await artist.browser.get("/stem-splits")).body);
    expect(listed.items.find((item) => item.id === split.id)?.beat_id).toBeNull();
    expect((await artist.browser.post(`/stem-splits/${split.id}/beat`, {})).status).toBe(202);
  });
});

describe("J-STEM-04 clean my take", () => {
  it("adds the vocal stem as a cleaned take and leaves the original alone", async () => {
    const artist = await newArtist(ctx);
    const other = await newArtist(ctx);
    const beat = await readyBeat(ctx, artist);
    const { song, take } = await readyTake(artist, beat.id);
    const split = await splitFromTake(artist, take.id);

    expectProblem(
      await other.browser.post(`/stem-splits/${split.id}/cleaned-take`),
      404,
      "not_found",
    );
    const response = await artist.browser.post(`/stem-splits/${split.id}/cleaned-take`);
    expect(response.status).toBe(202);
    await ctx.core.jobs.runUntilIdle();

    const cleanedId = (await getSplit(artist, split.id)).cleaned_take_id;
    expect(cleanedId).not.toBeNull();
    const cleaned = takeContract.parse(
      (await artist.browser.get(`/takes/${String(cleanedId)}`)).body,
    );
    expect(cleaned).toMatchObject({
      song_id: song.id,
      cleaned_from: take.id,
      role: "double",
      beat_id: beat.id,
      lyric_version_id: take.lyric_version_id,
      timing: take.timing,
      source: take.source,
      name: `${take.name} (cleaned)`,
      status: "ready",
    });
    expect(cleaned.files.original_id).not.toBe(split.stems?.vocals.file_id);
    const original = takeContract.parse((await artist.browser.get(`/takes/${take.id}`)).body);
    expect(original).toMatchObject({
      name: take.name,
      files: take.files,
      cleaned_from: null,
    });

    expectProblem(
      await artist.browser.post(`/stem-splits/${split.id}/cleaned-take`),
      409,
      "already_converted",
    );
    expect((await artist.browser.delete(`/takes/${String(cleanedId)}`)).status).toBe(204);
    expect((await getSplit(artist, split.id)).cleaned_take_id).toBeNull();
    expect((await artist.browser.post(`/stem-splits/${split.id}/cleaned-take`)).status).toBe(202);
    await ctx.core.jobs.runUntilIdle();
    const again = (await getSplit(artist, split.id)).cleaned_take_id;
    expect(again).not.toBeNull();
    expect(again).not.toBe(cleanedId);
    const recleaned = takeContract.parse(
      (await artist.browser.get(`/takes/${String(again)}`)).body,
    );

    const upload = await readySplit(artist);
    expectProblem(
      await artist.browser.post(`/stem-splits/${upload.id}/cleaned-take`),
      409,
      "take_missing",
    );

    expect((await artist.browser.delete(`/stem-splits/${split.id}`)).status).toBe(204);
    expect((await artist.browser.get(`/files/${recleaned.files.original_id}`)).status).toBe(200);
    expect((await artist.browser.get(`/files/${take.files.original_id}`)).status).toBe(200);
  });
});

describe("J-STEM-05 limits and failures", () => {
  it("runs one split at a time and refuses deleting it while it runs", async () => {
    const artist = await newArtist(ctx);
    const { take } = await readyTake(artist);
    const first = await uploadSplit(artist);
    expectProblem(await splitUploadOf(artist), 409, "split_in_progress");
    expectProblem(
      await artist.browser.post("/stem-splits/from-take", { take_id: take.id }),
      409,
      "split_in_progress",
    );
    expectProblem(
      await artist.browser.delete(`/stem-splits/${first.id}`),
      409,
      "split_in_progress",
    );
    await ctx.core.jobs.runUntilIdle();
    expect((await artist.browser.post("/stem-splits/from-take", { take_id: take.id })).status).toBe(
      201,
    );
  });

  it("fails a split the audio service refuses and keeps no stems", async () => {
    const artist = await newArtist(ctx);
    ctx.fakes.audio.respond("/v1/stems/split", new AudioRejectedError("too_long", 422));
    const created = await uploadSplit(artist);
    await ctx.core.jobs.runUntilIdle();
    const failed = await getSplit(artist, created.id);
    expect(failed).toMatchObject({ status: "failed", failure_code: "too_long", stems: null });
    expect((await getJob(artist, created.job.id)).error?.code).toBe("too_long");
    const files = await ctx.db
      .collection("files")
      .find({ owner_id: new Types.ObjectId(artist.id) })
      .toArray();
    expect(files.map((file) => z.string().parse(file.kind))).toEqual(["stem"]);
    expect(String(files[0]?._id)).toBe(created.source.file_id);
    const writes = ctx.fakes.audio.calls.findLast((call) => call.path === "/v1/stems/split");
    const { outputs } = z
      .object({ outputs: z.record(z.string(), z.object({ audio: z.string(), peaks: z.string() })) })
      .parse(writes?.body);
    for (const pair of Object.values(outputs)) {
      expect(await ctx.core.storage.stat(pair.audio)).toBeNull();
      expect(await ctx.core.storage.stat(pair.peaks)).toBeNull();
    }
    expectProblem(
      await artist.browser.post(`/stem-splits/${created.id}/beat`, {}),
      409,
      "split_not_ready",
    );
    expect((await artist.browser.delete(`/stem-splits/${created.id}`)).status).toBe(204);
    expectProblem(await artist.browser.get(`/files/${created.source.file_id}`), 404, "not_found");
  });

  it("retries an unreachable audio service and finishes the split", async () => {
    const artist = await newArtist(ctx);
    ctx.fakes.audio.respond("/v1/stems/split", new AudioUnavailableError());
    const created = await uploadSplit(artist);
    await ctx.core.jobs.runUntilIdle();
    ctx.fakes.clock.advance(MINUTE_MS);
    await ctx.core.jobs.runUntilIdle();
    expect((await getSplit(artist, created.id)).status).toBe("ready");
  });

  it("pages the list newest first and hides other artists' splits", async () => {
    const artist = await newArtist(ctx);
    const other = await newArtist(ctx);
    const ids: string[] = [];
    for (const title of ["One", "Two", "Three"]) {
      ids.push((await readySplit(artist, title)).id);
    }
    const first = stemSplitPage.parse((await artist.browser.get("/stem-splits?limit=2")).body);
    expect(first.items.map((split) => split.title)).toEqual(["Three", "Two"]);
    expect(first.next_cursor).not.toBeNull();
    const second = stemSplitPage.parse(
      (await artist.browser.get(`/stem-splits?limit=2&cursor=${String(first.next_cursor)}`)).body,
    );
    expect(second.items.map((split) => split.title)).toEqual(["One"]);
    expect(second.next_cursor).toBeNull();
    expectProblem(await artist.browser.get("/stem-splits?cursor=forged"), 400, "validation_failed");
    expectProblem(await artist.browser.get("/stem-splits?limit=101"), 400, "validation_failed");
    expect(stemSplitPage.parse((await other.browser.get("/stem-splits")).body).items).toEqual([]);

    const id = ids[0] ?? "";
    expectProblem(await other.browser.get(`/stem-splits/${id}`), 404, "not_found");
    expectProblem(await other.browser.delete(`/stem-splits/${id}`), 404, "not_found");
    expectProblem(await artist.browser.get("/stem-splits/not-an-id"), 404, "not_found");
    expect((await getSplit(artist, id)).title).toBe("One");
  });

  it("limits split requests to ten an hour", async () => {
    const artist = await newArtist(ctx);
    for (let index = 0; index < 10; index += 1) {
      expect((await splitUploadOf(artist)).status).toBe(201);
      await ctx.core.jobs.runUntilIdle();
    }
    expectProblem(await splitUploadOf(artist), 429, "rate_limited");
  });
});

describe("J-STEM-05 stems switched off", () => {
  let off: AuthTestApp;
  beforeAll(async () => {
    off = await buildAuthTestApp({ STEMS_ENABLED: "false" });
    installAudioFakes(off);
    installStemFakes(off);
  });
  afterAll(async () => {
    await off.close();
  });

  it("answers stems_unavailable to every create and keeps reads working", async () => {
    const artist = await newArtist(off);
    const upload = await artist.browser.postFile(
      "/stem-splits",
      Buffer.from("x"),
      "a.wav",
      "audio/wav",
    );
    expectProblem(upload, 503, "stems_unavailable");
    expectProblem(
      await artist.browser.post("/stem-splits/from-take", {
        take_id: new Types.ObjectId().toHexString(),
      }),
      503,
      "stems_unavailable",
    );
    expect((await artist.browser.get("/stem-splits")).status).toBe(200);
  });
});

describe("J-STEM-06 cascades", () => {
  it("deleting a split removes its files and keeps the beat made from it", async () => {
    const artist = await newArtist(ctx);
    const split = await readySplit(artist);
    expect((await artist.browser.post(`/stem-splits/${split.id}/beat`, {})).status).toBe(202);
    await ctx.core.jobs.runUntilIdle();
    const beatId = String((await getSplit(artist, split.id)).beat_id);

    expect((await artist.browser.delete(`/stem-splits/${split.id}`)).status).toBe(204);
    expectProblem(await artist.browser.get(`/stem-splits/${split.id}`), 404, "not_found");
    expectProblem(await artist.browser.delete(`/stem-splits/${split.id}`), 404, "not_found");
    for (const fileId of [...stemFileIds(split), split.source.file_id]) {
      expectProblem(await artist.browser.get(`/files/${fileId}`), 404, "not_found");
    }
    expect((await artist.browser.get(`/beats/${beatId}`)).status).toBe(200);
  });

  it("deleting a song removes the splits of its takes", async () => {
    const artist = await newArtist(ctx);
    const { song, take } = await readyTake(artist);
    const split = await splitFromTake(artist, take.id);
    const upload = await readySplit(artist);
    expect((await artist.browser.delete(`/songs/${song.id}`)).status).toBe(204);
    await ctx.core.jobs.runUntilIdle();
    expectProblem(await artist.browser.get(`/stem-splits/${split.id}`), 404, "not_found");
    expect((await artist.browser.get(`/stem-splits/${upload.id}`)).status).toBe(200);
    for (const fileId of stemFileIds(split)) {
      expectProblem(await artist.browser.get(`/files/${fileId}`), 404, "not_found");
    }
  });

  it("deleting the account removes every split", async () => {
    const artist = await newArtist(ctx);
    await readySplit(artist);
    expect((await artist.browser.post("/me/deletion", { password: PASSWORD })).status).toBe(202);
    ctx.fakes.clock.advance(16 * MINUTE_MS);
    await ctx.core.jobs.runUntilIdle();
    const owner = { owner_id: new Types.ObjectId(artist.id) };
    expect(await ctx.db.collection("stem_splits").countDocuments(owner)).toBe(0);
    expect(await ctx.db.collection("files").countDocuments(owner)).toBe(0);
  });
});
